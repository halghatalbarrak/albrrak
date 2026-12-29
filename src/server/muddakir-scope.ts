import type { Prisma, PrismaClient } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { isSupervisorCapable } from "./muddakir-staff";

// حفّاظ المشرف الآن: المسندون إليه، ومن ينوب عنهم في مدّة الإنابة (muddakir-deputy). مصدرٌ واحدٌ لكلّ حارس.

type Db = PrismaClient | Prisma.TransactionClient;

export interface DeputyLink { studentId: string; absentId: string; endsOn: string }

/** إنابات هذا النائب السارية الآن (ولحافظٍ واحدٍ إن ذُكر). */
export async function deputyLinks(db: Db, deputyId: string, now: Date = new Date(), studentId?: string): Promise<DeputyLink[]> {
  const today = new Date(`${makkahDayDate(now)}T00:00:00Z`);
  const rows = await db.muddakirDeputy.findMany({ where: { deputyId, cancelledAt: null, startsOn: { lte: today }, endsOn: { gte: today }, ...(studentId ? { studentId } : {}) } });
  if (!rows.length || !(await isSupervisorCapable(db, deputyId))) return [];
  const held = await db.muddakirSupervision.findMany({ where: { endedAt: null, OR: rows.map((r) => ({ studentId: r.studentId, supervisorId: r.absentId })) }, select: { studentId: true } });
  return rows.filter((r) => held.some((h) => h.studentId === r.studentId)).map((r) => ({ studentId: r.studentId, absentId: r.absentId, endsOn: r.endsOn.toISOString().slice(0, 10) }));
}

/** حفّاظ المشرف الآن: المسندون إليه، ومن ينوب عنهم اليوم. */
export async function supervisedIds(db: Db, supervisorId: string, now: Date = new Date()): Promise<string[]> {
  const [own, deputy] = await Promise.all([
    db.muddakirSupervision.findMany({ where: { supervisorId, endedAt: null }, select: { studentId: true } }),
    deputyLinks(db, supervisorId, now),
  ]);
  return [...new Set([...own, ...deputy].map((x) => x.studentId))];
}
