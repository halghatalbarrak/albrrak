import type { Prisma, PrismaClient, QuranDaySuspension } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";

// إيقاف من لم يحضر اليوم القرآنيّ: قراءته لمن يحسب أيّام الحافظ. الإيقاف والبتّ فيه في quran-day-absence.

type Db = PrismaClient | Prisma.TransactionClient;

export const activeSuspension = (db: Db, studentId: string): Promise<QuranDaySuspension | null> =>
  db.quranDaySuspension.findFirst({ where: { studentId, decision: null } });

/** هل كان الحافظ موقوفاً في يوم مكّة هذا؟ من يوم إيقافه إلى يوم البتّ فيه، شاملَين. لا يُحسب عليه تقصيراً. */
export async function suspendedDays(db: Db, studentIds: string[]): Promise<(studentId: string, day: string) => boolean> {
  const rows = studentIds.length ? await db.quranDaySuspension.findMany({ where: { studentId: { in: studentIds } }, select: { studentId: true, suspendedAt: true, decidedAt: true } }) : [];
  const spans = rows.map((r) => ({ id: r.studentId, from: makkahDayDate(r.suspendedAt), to: r.decidedAt && makkahDayDate(r.decidedAt) }));
  return (studentId, day) => spans.some((s) => s.id === studentId && s.from <= day && (!s.to || day <= s.to));
}
