import type { Prisma, QuranDay } from "@prisma/client";

import { foldHizb, type HizbEvent, liveMarks, type QuranDayType } from "@/lib/muddakir";
import { makkahDayDate } from "@/lib/makkah-day";
import { quranDayPoints, type PointEntryDraft } from "@/lib/points";
import { liveEntries, postPoints, reconcilePoints, reversePoints } from "./points-ledger";
import { pointsStart, pointsValues } from "./points-values";
import { memorizedHizb } from "./quran-day-memorized";

// نقاط اليوم القرآنيّ (MUDDAKIR_RULES §١٤): تُحسب عند إغلاقه، وتُراجَع إن وصل بعده تسميعٌ متأخّر أو أُعيد فتحه.

type Tx = Prisma.TransactionClient;
const counted = async (tx: Tx, day: QuranDay) => { const start = await pointsStart(tx); return !start || makkahDayDate(day.openedAt) >= start; };

/** ما سُمّع لحافظٍ في يومه بالأجزاء، وأخطاؤه. */
export function heardOf(mine: readonly HizbEvent[], memorized: Awaited<ReturnType<typeof memorizedHizb>>, id: string): { juz: number; errors: number } {
  let juz = 0, errors = 0;
  for (const { hizb, ranges } of memorized.of(id)) {
    const state = foldHizb(mine.filter((e) => e.hizb === hizb));
    errors += state.errors;
    if (!state.finished) continue;
    const { startPage, endPage } = memorized.all.find((h) => h.hizb === hizb)!;
    juz += ranges.reduce((a, [x, y]) => a + y - x + 1, 0) / (endPage - startPage + 1) / 2;
  }
  return { juz, errors };
}

/**
 * تقييم الحفّاظ على مجموع ما سُمّع لهم، وأجر كلّ مسمّعٍ له حساب طالب عن كلّ حافظٍ مرّة. `only`: حفّاظٌ بعينهم.
 * الحزب يُعدّ مسموعاً إذا أنهاه المسمّع («أنهيت الحزب»)، والأخطاء كلّها تُعدّ.
 */
export async function settleQuranDay(tx: Tx, day: QuranDay, actorId: string, only?: string[]): Promise<void> {
  if (!day.closedAt || !(await counted(tx, day))) return;
  const [v, rows] = await Promise.all([pointsValues(tx), tx.quranDayEvent.findMany({ where: { dayId: day.id, ...(only ? { studentId: { in: only } } : {}) }, orderBy: { seq: "asc" } })]);
  const events = rows.map((e) => ({ ...e, type: e.type as QuranDayType }));
  const ids = [...new Set(events.map((e) => e.studentId))];
  const date = makkahDayDate(day.openedAt);
  const memorized = await memorizedHizb(tx, ids);
  const live = await liveEntries(tx, { ref: { startsWith: day.id }, rule: { in: ["QURAN_DAY", "LISTENER"] } });

  const pairs = new Set<string>(); // مسمّعٌ:حافظ
  for (const id of ids) {
    const mine = events.filter((e) => e.studentId === id), marks = liveMarks(mine);
    for (const e of marks) pairs.add(`${e.listenerUserId}:${id}`);
    const { juz, errors } = heardOf(mine, memorized, id);
    const wanted: PointEntryDraft[] = marks.length ? [{ rule: "QURAN_DAY", ref: day.id, day: date, ...quranDayPoints(juz, errors, v) }] : [];
    const was = live.filter((r) => r.rule === "QURAN_DAY" && r.studentId === id);
    await reconcilePoints(tx, id, was, wanted, actorId);
    // التقييم نفسه وتغيّرت أرقامه: تُحدَّث، فالكشف بالأخطاء الفعليّة.
    const same = was.find((r) => r.code === wanted[0]?.code);
    if (same) await tx.pointEntry.update({ where: { id: same.id }, data: { facts: wanted[0]!.facts } });
  }

  const listeners = await tx.student.findMany({ where: { deletedAt: null, userId: { in: [...new Set(events.map((e) => e.listenerUserId))] } }, select: { id: true, userId: true } });
  for (const l of listeners) {
    const heard = ids.filter((id) => id !== l.id && pairs.has(`${l.userId}:${id}`));
    const was = live.filter((r) => r.rule === "LISTENER" && r.studentId === l.id && (!only || only.some((id) => r.ref.endsWith(`:${id}`))));
    await reconcilePoints(tx, l.id, was, heard.map((id) => ({ rule: "LISTENER", ref: `${day.id}:${id}`, day: date, code: "HEARD", amount: v.listener })), actorId);
  }
}

/** يخصم ممّن حُضِّر غائباً حين يُوقَف. ومن لم يُحضَّر لا يُخصم منه. */
export async function chargeAbsent(tx: Tx, day: QuranDay, studentIds: string[], actorId: string): Promise<void> {
  if (!(await counted(tx, day))) return;
  const { quranAbsent } = await pointsValues(tx);
  const marked = await tx.quranDayAttendance.findMany({ where: { dayId: day.id, status: "ABSENT", studentId: { in: studentIds } }, select: { studentId: true } });
  for (const { studentId } of marked) await postPoints(tx, studentId, { rule: "QURAN_ABSENT", ref: day.id, day: makkahDayDate(day.openedAt), code: "ABSENT", amount: -quranAbsent }, actorId);
}

/** ثبت أنّه حضر: يُردّ ما خُصم. */
export async function refundAbsent(tx: Tx, dayId: string, studentId: string, actorId: string): Promise<void> {
  for (const r of await liveEntries(tx, { rule: "QURAN_ABSENT", ref: dayId, studentId })) await reversePoints(tx, r, actorId);
}
