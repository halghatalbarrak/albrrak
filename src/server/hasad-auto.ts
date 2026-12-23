import { ProgramKey, ProgressState, StageKind, type Prisma } from "@prisma/client";

import { maraqiKeySpan } from "@/lib/maraqi-order";
import { emitEvent } from "./events";
import { getHasadSettings } from "./hasad-settings";
import type { AyahRange } from "./mushaf";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";

// الحصاد التلقائيّ (§١٤): حين يُتمّ حفظٌ متقنٌ حزباً، يصير الطالب «بانتظار الحصاد» بلا إعلانٍ
// من المعلّم. الحدث ⚙: كلّ حزب، أو كلّ جزء، أو كلّ أسبوعين. والمختبِر يبدأ يدويّاً.
// لا يُجدوَل ما أتمّه الطالب قبل هذه الجلسة، فلا يمتلئ الحصاد بمحفوظٍ قديم.

const BIWEEKLY_MS = 14 * 86_400_000;
const ayahCount = (s: number) => SURAH_AYAH_COUNTS[s];

export async function maybeScheduleHasad(
  tx: Prisma.TransactionClient,
  args: { studentId: string; actorId: string; range: AyahRange },
): Promise<string[]> {
  const rows = await tx.stage.findMany({
    where: { kind: StageKind.SUB_STAGE, program: { key: ProgramKey.MARAQI }, hizbNumber: { not: null }, fromSurah: { not: null }, fromAyah: { not: null }, toSurah: { not: null }, toAyah: { not: null } },
    select: { id: true, hizbNumber: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true },
  });
  const session = maraqiKeySpan(args.range, ayahCount);
  const hizbs = rows.map((h) => ({
    id: h.id, hizb: h.hizbNumber as number,
    last: maraqiKeySpan({ fromSurah: h.fromSurah!, fromAyah: h.fromAyah!, toSurah: h.toSurah!, toAyah: h.toAyah! }, ayahCount).last,
  }));
  const finished = hizbs.filter((h) => h.last >= session.first && h.last <= session.last);

  const { event } = await getHasadSettings(tx);
  let due = finished;
  if (event === "JUZ") {
    const juz = (h: number) => Math.ceil(h / 2);
    due = hizbs.filter((h) => finished.some((f) => juz(f.hizb) === juz(h.hizb)))
      .filter((h, _, all) => all.filter((x) => juz(x.hizb) === juz(h.hizb)).every((x) => x.last <= session.last));
  } else if (event === "BIWEEKLY") {
    const since = new Date(Date.now() - BIWEEKLY_MS);
    const [conducted, declared] = await Promise.all([
      tx.hasad.findFirst({ where: { studentId: args.studentId, conductedAt: { gte: since } }, select: { id: true } }),
      tx.stageProgress.findFirst({ where: { studentId: args.studentId, readyDeclaredAt: { gte: since } }, select: { id: true } }),
    ]);
    const latest = hizbs.filter((h) => h.last <= session.last).sort((a, b) => b.last - a.last)[0];
    due = conducted || declared || !latest ? [] : [latest];
  }
  if (due.length === 0) return [];

  const known = await tx.stageProgress.findMany({
    where: { studentId: args.studentId, stageId: { in: due.map((h) => h.id) }, state: { in: [ProgressState.COMPLETED, ProgressState.AWAITING_HASAD] } },
    select: { stageId: true },
  });
  const skip = new Set(known.map((k) => k.stageId));
  const ids = due.filter((h) => !skip.has(h.id)).map((h) => h.id);
  const now = new Date();
  for (const stageId of ids) {
    await tx.stageProgress.upsert({
      where: { studentId_stageId: { studentId: args.studentId, stageId } },
      update: { state: ProgressState.AWAITING_HASAD, readyDeclaredAt: now },
      create: { studentId: args.studentId, stageId, state: ProgressState.AWAITING_HASAD, startedAt: now, readyDeclaredAt: now },
    });
    await emitEvent(tx, {
      type: "HASAD_AUTO_SCHEDULED", subjectType: "Stage", subjectId: stageId, actorId: args.actorId,
      payload: { studentId: args.studentId, event },
    });
  }
  return ids;
}
