import { ProgramKey, type Prisma, type PrismaClient, type QuranDaySuspension } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";

// ما يوقف الحافظ: غيابه عن اليوم القرآنيّ (البتّ فيه في quran-day-absence)، أو غيابه الثاني عن اللقاء (muddakir-meeting-absence)، أو تعليقه المؤقّت على قيده
// (enrollment). القراءة هنا لمن يحسب أيّامه أو يفتح شاشته.

type Db = PrismaClient | Prisma.TransactionClient;

/** يحمل مدّة التعليق المنتهي { from, to }، ومنه تُحسب أيّامه عذراً. */
export const HAFIZ_RESUMED = "MUDDAKIR_HAFIZ_RESUMED";

export const activeSuspension = (db: Db, studentId: string): Promise<QuranDaySuspension | null> =>
  db.quranDaySuspension.findFirst({ where: { studentId, decision: null } });

/** المعلّقون الآن: قيدهم في مُدَّكِر قائمٌ وعليه تعليق. */
export async function pausedHafizIds(db: Db): Promise<Set<string>> {
  const rows = await db.enrollment.findMany({ where: { endedAt: null, suspendedAt: { not: null }, program: { key: ProgramKey.MUDDAKIR } }, select: { studentId: true } });
  return new Set(rows.map((r) => r.studentId));
}

/** ما يغلق شاشة الحافظ الآن: منذ متى، وبأيّ رسالة. */
export async function hafizStop(db: Db, studentId: string): Promise<{ since: Date; error: "hafizSuspended" | "hafizPaused" | "hafizMeetingStopped" } | null> {
  const [absent, paused, meeting] = await Promise.all([
    activeSuspension(db, studentId),
    db.enrollment.findFirst({ where: { studentId, endedAt: null, suspendedAt: { not: null }, program: { key: ProgramKey.MUDDAKIR } }, select: { suspendedAt: true } }),
    db.muddakirMeetingStop.findFirst({ where: { studentId, decision: null }, select: { stoppedAt: true } }),
  ]);
  if (absent) return { since: paused && paused.suspendedAt! < absent.suspendedAt ? paused.suspendedAt! : absent.suspendedAt, error: "hafizSuspended" };
  return paused ? { since: paused.suspendedAt!, error: "hafizPaused" } : meeting && { since: meeting.stoppedAt, error: "hafizMeetingStopped" };
}

/**
 * هل كان الحافظ موقوفاً أو معلّقاً في يوم مكّة هذا؟ من يوم إيقافه إلى يوم إرجاعه، شاملَين. لا يُحسب عليه تقصيراً.
 * التعليق القائم على القيد، والمنتهي في حدث إرجاعه (القيد يُمسح منه التعليق عند الإرجاع).
 */
export async function suspendedDays(db: Db, studentIds: string[]): Promise<(studentId: string, day: string) => boolean> {
  if (!studentIds.length) return () => false;
  const mine = { studentId: { in: studentIds } };
  const [absent, stops, paused, resumed] = await Promise.all([
    db.quranDaySuspension.findMany({ where: mine, select: { studentId: true, suspendedAt: true, decidedAt: true } }),
    db.muddakirMeetingStop.findMany({ where: mine, select: { studentId: true, stoppedAt: true, decidedAt: true } }),
    db.enrollment.findMany({ where: { ...mine, suspendedAt: { not: null }, program: { key: ProgramKey.MUDDAKIR } }, select: { studentId: true, suspendedAt: true, endedAt: true } }),
    db.event.findMany({ where: { type: HAFIZ_RESUMED, subjectType: "Student", subjectId: { in: studentIds } }, select: { subjectId: true, payload: true } }),
  ]);
  const day = (d: Date) => makkahDayDate(d);
  const spans = [
    ...absent.map((r) => ({ id: r.studentId, from: day(r.suspendedAt), to: r.decidedAt && day(r.decidedAt) })),
    ...stops.map((r) => ({ id: r.studentId, from: day(r.stoppedAt), to: r.decidedAt && day(r.decidedAt) })),
    ...paused.map((r) => ({ id: r.studentId, from: day(r.suspendedAt!), to: r.endedAt && day(r.endedAt) })),
    ...resumed.flatMap((r) => {
      const p = r.payload as { from?: unknown; to?: unknown } | null;
      return typeof p?.from === "string" && typeof p.to === "string" ? [{ id: r.subjectId, from: day(new Date(p.from)), to: day(new Date(p.to)) }] : [];
    }),
  ];
  return (studentId, on) => spans.some((s) => s.id === studentId && s.from <= on && (!s.to || on <= s.to));
}
