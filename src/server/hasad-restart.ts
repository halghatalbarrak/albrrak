import { ProgramKey, ProgressState, StageKind, type Prisma, type PrismaClient } from "@prisma/client";

import { makkahDayStart } from "@/lib/makkah-day";
import { maraqiKey, maraqiKeySpan, pointOfKey, previousPoint, type AyahPoint } from "@/lib/maraqi-order";
import type { RestartFrom } from "@/lib/hasad-rating";
import { arNum } from "@/lib/format";
import { surahName } from "@/lib/surah-names";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { trackPolicyAndUnits } from "./maraqi-consolidation";
import { HASAD_RESTARTED, loadMaraqiPhases, maraqiFrontierKey } from "./maraqi-phase";
import { ayahOrdinal, SURAH_AYAH_COUNTS } from "./quran-ordinal";

// إعادة الطالب بعد الحصاد (§١٤). تمرّ بالتسكين القائم: يُضبط موضع الوصول (MaraqiPlacement) على ما
// قبل نقطة البداية، فتقترح وجهة اليوم الحفظَ منها. ولا يُمسّ سجلّ الجلسات السابقة ولا نقاطها.

type Db = PrismaClient | Prisma.TransactionClient;
const DAY_MS = 86_400_000;
const ayahCount = (s: number) => SURAH_AYAH_COUNTS[s];
export const KIND_HASAD_RESTART = "HASAD_RESTART";

interface HizbRow { id: string; first: number; last: number; has: (surah: number, ayah: number) => boolean }

export async function loadHizbKeys(db: Db): Promise<HizbRow[]> {
  const rows = await db.stage.findMany({
    where: { kind: StageKind.SUB_STAGE, program: { key: ProgramKey.MARAQI }, fromSurah: { not: null }, fromAyah: { not: null }, toSurah: { not: null }, toAyah: { not: null } },
    select: { id: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true },
  });
  return rows
    .map((h) => {
      const from = ayahOrdinal(h.fromSurah!, h.fromAyah!), to = ayahOrdinal(h.toSurah!, h.toAyah!);
      return {
        id: h.id,
        ...maraqiKeySpan({ fromSurah: h.fromSurah!, fromAyah: h.fromAyah!, toSurah: h.toSurah!, toAyah: h.toAyah! }, ayahCount),
        // الانتماء بترتيب المصحف: الأحزاب تتداخل بترتيب الحفظ حيث يقطع الحدُّ سورة.
        has: (surah: number, ayah: number) => { const o = ayahOrdinal(surah, ayah); return o >= from && o <= to; },
      };
    })
    .sort((a, b) => a.first - b.first);
}

export interface RestartArgs {
  studentId: string;
  from: RestartFrom;
  /** الحزب المحصود (SEGMENT)، أو المرحلة الأصليّة في حصاد المرحلة. */
  stageId?: string;
  errors: { surah?: number; ayah?: number }[];
}

/** نقطة البداية من الاختيار. تُوسَّع إلى أوّل وحدة المسار التي تقع فيها، فلا يسقط أوّلها. */
export async function resolveRestartStart(args: RestartArgs, db: PrismaClient): Promise<AyahPoint> {
  const hizbs = await loadHizbKeys(db);
  let key: number | null = null;
  if (args.from === "SEGMENT") {
    key = hizbs.find((h) => h.id === args.stageId)?.first ?? null;
  } else if (args.from === "WORST_HIZB") {
    const count = new Map<HizbRow, number>();
    for (const e of args.errors) {
      if (e.surah === undefined || e.ayah === undefined) continue;
      const h = hizbs.find((x) => x.has(e.surah!, e.ayah!));
      if (h) count.set(h, (count.get(h) ?? 0) + 1);
    }
    // الأكثر أخطاءً، وعند التساوي الأسبق حفظاً (الترتيب تصاعديّ والمقارنة «أكبر» فقط).
    let best = 0;
    for (const h of hizbs) if ((count.get(h) ?? 0) > best) { best = count.get(h)!; key = h.first; }
    if (key === null) throw verr("hasadRestartNoErrors");
  } else {
    const phases = await loadMaraqiPhases(db);
    const at = hizbs.find((h) => h.id === args.stageId)?.first ?? (await currentKey(args.studentId, db));
    const phase = phases.find((p) => p.id === args.stageId) ?? phases.find((p) => at <= p.endKey) ?? phases[phases.length - 1];
    key = phase ? maraqiKey(phase.fromSurah, phase.fromAyah) : null;
  }
  if (key === null) throw verr("hasadRestartPointMissing");
  const start = key;
  const { units } = await trackPolicyAndUnits(args.studentId, db);
  const unit = units.find((u) => maraqiKey(u.startSurah, u.startAyah) <= start && maraqiKey(u.endSurah, u.endAyah) >= start);
  return pointOfKey(unit ? maraqiKey(unit.startSurah, unit.startAyah) : start);
}

async function currentKey(studentId: string, db: Db): Promise<number> {
  const placed = await db.maraqiPlacement.findUnique({ where: { studentId }, select: { reachedSurah: true, reachedAyah: true } });
  const p = placed?.reachedSurah != null ? maraqiKey(placed.reachedSurah, placed.reachedAyah ?? 1) : -1;
  return Math.max(p, (await maraqiFrontierKey(db, studentId)) ?? -1);
}

/** يُرجع الطالب إلى نقطة البداية. داخل معاملة المستدعي. */
export async function applyRestart(
  tx: Prisma.TransactionClient,
  args: { studentId: string; actorId: string; from: RestartFrom; start: AyahPoint },
): Promise<void> {
  const { studentId, start } = args;
  const now = new Date();
  const today = makkahDayStart(now);
  const upTo = await currentKey(studentId, tx);
  // جلسةُ حفظٍ رُصدت اليوم سبقت القرار، فلا تُحتسب بعد الإعادة.
  const recordedToday = await tx.dailySession.findFirst({ where: { studentId, date: today, hifzFromSurah: { not: null } }, select: { id: true } });
  const since = recordedToday ? new Date(today.getTime() + DAY_MS) : today;

  const reached = previousPoint(start, ayahCount);
  const placement = { reachedSurah: reached?.surah ?? null, reachedAyah: reached?.ayah ?? null, updatedAt: recordedToday ? new Date(now.getTime() + DAY_MS) : now };
  await tx.maraqiPlacement.upsert({ where: { studentId }, update: placement, create: { studentId, ...placement } });

  // الأحزاب من نقطة البداية إلى ما بلغه تُفتح من جديد، فتُحصد حين يُتمّها.
  const startKey = maraqiKey(start.surah, start.ayah);
  const reopened = (await loadHizbKeys(tx)).filter((h) => h.first >= startKey && h.first <= upTo).map((h) => h.id);
  await tx.stageProgress.updateMany({
    where: { studentId, stageId: { in: reopened }, state: { in: [ProgressState.COMPLETED, ProgressState.AWAITING_HASAD] } },
    data: { state: ProgressState.IN_PROGRESS, completedAt: null, readyDeclaredAt: null },
  });

  // إجازة المرحلة التي لم تُعتمد تسقط، وتبدأ من جديد حين يبلغ حدّها ثانيةً.
  const ahead = (await loadMaraqiPhases(tx)).filter((p) => p.endKey >= startKey).map((p) => p.id);
  const done = await tx.stageProgress.findMany({ where: { studentId, stageId: { in: ahead }, state: ProgressState.COMPLETED }, select: { stageId: true } });
  const doneIds = new Set(done.map((d) => d.stageId));
  await tx.stageExamLeave.deleteMany({ where: { studentId, mainStageId: { in: ahead.filter((id) => !doneIds.has(id)) } } });

  await emitEvent(tx, {
    type: HASAD_RESTARTED, subjectType: "Student", subjectId: studentId, actorId: args.actorId,
    payload: { from: args.from, startSurah: start.surah, startAyah: start.ayah, since: since.toISOString(), reopened: reopened.length },
  });
  await notifyGuardian(tx, studentId, start, today);
}

async function notifyGuardian(tx: Prisma.TransactionClient, studentId: string, start: AyahPoint, day: Date): Promise<void> {
  const s = await tx.student.findUnique({ where: { id: studentId }, select: { user: { select: { nameAsInId: true } } } });
  const name = s?.user.nameAsInId ?? "ابنكم";
  const data = {
    subject: `نتيجة الحصاد — ${name}`,
    body: [
      "السلام عليكم ورحمة الله وبركاته", "",
      `سمّعنا لـ${name} محفوظه. وسيعيد الحفظ من سورة ${surahName(start.surah)}، الآية ${arNum(start.ayah)}، ليثبت حفظه.`,
      "شجّعوه، وراجعوا معه في البيت. بارك الله فيكم.", "",
      "حلقات الشيخ محمد البراك",
    ].join("\n"),
    readAt: null,
  };
  await tx.guardianMessage.upsert({
    where: { studentId_kind_refDate: { studentId, kind: KIND_HASAD_RESTART, refDate: day } },
    update: data,
    create: { studentId, kind: KIND_HASAD_RESTART, refDate: day, ...data },
  });
}
