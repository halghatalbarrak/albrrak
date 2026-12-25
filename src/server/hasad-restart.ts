import { ApprovalKind, ApprovalStatus, HasadCaseStatus, Prisma, ProgramKey, ProgressState, StageKind } from "@prisma/client";

import { makkahDayStart } from "@/lib/makkah-day";
import { maraqiKey, previousPoint, type AyahPoint } from "@/lib/maraqi-order";
import { arNum } from "@/lib/format";
import { surahName } from "@/lib/surah-names";
import { emitEvent } from "./events";
import { OPEN_STATUSES } from "./hasad-hold";
import { loadHizbs, memorizedUpTo } from "./hasad-memorized";
import { HASAD_RESTARTED } from "./maraqi-phase";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";
import { suggestTrackForStudent } from "./student-setup";
import { assignMaraqiTrackInTx } from "./track-assignment";

// إعادة الطالب بعد الحصاد (الحكم ١٠). تمرّ بالتسكين القائم: يُضبط موضع الوصول (MaraqiPlacement) على
// ما قبل نقطة البداية، فتقترح وجهة اليوم الحفظَ منها. ولا يُمسّ سجلّ الجلسات ولا خريطة الضعف.

const DAY_MS = 86_400_000;
const ayahCount = (s: number) => SURAH_AYAH_COUNTS[s];
export const KIND_HASAD_RESTART = "HASAD_RESTART";

/** أوّل البرنامج: الفاتحة ثمّ الناس. */
export const PROGRAM_START: AyahPoint = { surah: 1, ayah: 1 };

export interface RestartArgs {
  studentId: string;
  actorId: string;
  start: AyahPoint;
  /** ما خُصم من نقاطه، ليُذكر في رسالة وليّه. */
  penalty?: number;
}

/** يُرجع الطالب إلى نقطة البداية. داخل معاملة المستدعي. */
export async function applyRestart(tx: Prisma.TransactionClient, args: RestartArgs): Promise<void> {
  const { studentId, start } = args;
  const now = new Date();
  const today = makkahDayStart(now);
  const full = start.surah === PROGRAM_START.surah && start.ayah === PROGRAM_START.ayah;
  const upTo = (await memorizedUpTo([studentId], tx)).get(studentId) ?? -1;
  // جلسةُ حفظٍ رُصدت اليوم سبقت القرار، فلا تُحتسب بعد الإعادة.
  const recordedToday = await tx.dailySession.findFirst({ where: { studentId, date: today, hifzFromSurah: { not: null } }, select: { id: true } });
  const since = recordedToday ? new Date(today.getTime() + DAY_MS) : today;

  const before = await tx.maraqiPlacement.findUnique({ where: { studentId }, select: { reachedSurah: true, reachedAyah: true, outOfOrder: true } });
  const reached = previousPoint(start, ayahCount);
  const placement = {
    reachedSurah: reached?.surah ?? null, reachedAyah: reached?.ayah ?? null,
    updatedAt: recordedToday ? new Date(now.getTime() + DAY_MS) : now,
    ...(full ? { outOfOrder: Prisma.DbNull } : {}), // من يبدأ من جديدٍ لا يتخطّى شيئاً
  };
  await tx.maraqiPlacement.upsert({ where: { studentId }, update: placement, create: { studentId, ...placement } });

  // ما أتمّه من نقطة البداية يُفتح من جديد، فيُحصد حين يُتمّه. وتاريخ إتمامه السابق في الحدث.
  const startKey = maraqiKey(start.surah, start.ayah);
  const hizbs = (await loadHizbs(tx)).filter((h) => h.first >= startKey && h.first <= upTo).map((h) => h.id);
  const reopen: Prisma.StageProgressWhereInput = {
    studentId, state: { in: [ProgressState.COMPLETED, ProgressState.AWAITING_HASAD] },
    ...(full
      ? { stage: { program: { key: ProgramKey.MARAQI }, kind: { in: [StageKind.SUB_STAGE, StageKind.MAIN_STAGE] } } }
      : { stageId: { in: hizbs } }),
  };
  const reopened = await tx.stageProgress.findMany({ where: reopen, select: { stageId: true, completedAt: true } });
  await tx.stageProgress.updateMany({ where: reopen, data: { state: ProgressState.IN_PROGRESS, completedAt: null, readyDeclaredAt: null } });

  if (full) await closeOthers(tx, args);

  await emitEvent(tx, {
    type: HASAD_RESTARTED, subjectType: "Student", subjectId: studentId, actorId: args.actorId,
    payload: {
      startSurah: start.surah, startAyah: start.ayah, since: since.toISOString(), penalty: args.penalty ?? 0,
      placementBefore: before as unknown as Prisma.InputJsonValue,
      reopened: reopened.map((r) => ({ stageId: r.stageId, completedAt: r.completedAt?.toISOString() ?? null })),
    },
  });

  if (full) {
    const { suggestedTrackId } = await suggestTrackForStudent(studentId, tx);
    const current = await tx.trackAssignment.findFirst({ where: { studentId, endedAt: null }, orderBy: { startedAt: "desc" }, select: { trackId: true } });
    if (suggestedTrackId && suggestedTrackId !== current?.trackId) {
      await assignMaraqiTrackInTx(tx, { studentId, trackId: suggestedTrackId, source: "AUTO_FROM_FRONTIER", actorId: args.actorId });
    }
  }
  await notifyGuardian(tx, args, today);
}

/** من بدأ من الفاتحة سقطت حصاداته المفتوحة الأخرى، واقتراح انتقاله الذي لم يُبتّ. */
async function closeOthers(tx: Prisma.TransactionClient, a: RestartArgs): Promise<void> {
  await tx.hasadCase.updateMany({
    where: { studentId: a.studentId, status: { in: OPEN_STATUSES } },
    data: { status: HasadCaseStatus.CANCELLED, closedAt: new Date(), closedById: a.actorId },
  });
  await tx.approval.updateMany({
    where: { kind: ApprovalKind.STAGE_TRANSITION, status: ApprovalStatus.PENDING, payload: { path: ["studentId"], equals: a.studentId } },
    data: { status: ApprovalStatus.REJECTED, decidedBy: a.actorId, decidedAt: new Date(), decisionNote: "سقط آليّاً: بدأ الطالب الحفظ من الفاتحة بعد المحاولة الثالثة" },
  });
}

async function notifyGuardian(tx: Prisma.TransactionClient, a: RestartArgs, day: Date): Promise<void> {
  const s = await tx.student.findUnique({ where: { id: a.studentId }, select: { user: { select: { nameAsInId: true } } } });
  const name = s?.user.nameAsInId ?? "ابنكم";
  const data = {
    subject: `نتيجة الحصاد — ${name}`,
    body: [
      "السلام عليكم ورحمة الله وبركاته", "",
      `سمّعنا لـ${name} محفوظه. وسيعيد الحفظ من سورة ${surahName(a.start.surah)}، الآية ${arNum(a.start.ayah)}، ليثبت حفظه.`,
      ...(a.penalty ? [`وخُصم من رصيده ${arNum(a.penalty)} نقطة بحسب نظام الحصاد، ويعوّضها بإذن الله باجتهاده.`] : []),
      "ما حفظه لم يضع: كلّ مراجعةٍ تُقرّبه من الإتقان. شجّعوه، وراجعوا معه في البيت. بارك الله فيكم.", "",
      "حلقات الشيخ محمد البراك",
    ].join("\n"),
    readAt: null,
  };
  await tx.guardianMessage.upsert({
    where: { studentId_kind_refDate: { studentId: a.studentId, kind: KIND_HASAD_RESTART, refDate: day } },
    update: data,
    create: { studentId: a.studentId, kind: KIND_HASAD_RESTART, refDate: day, ...data },
  });
}
