import type { PrismaClient } from "@prisma/client";

import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import type { ClassCalendar } from "./class-days";
import type { FollowUpCode } from "./dashboard";

// «تمت المتابعة»: من توبع يختفي من «يحتاجون متابعة»، ويعود إن تكرّر سببه بعد انقطاعه، أو استمرّ، أو ظهر له سببٌ آخر.

export type FollowReason = FollowUpCode | "AWAITING_READING" | "AWAITING_ACCEPTANCE";
/** يعود من استمرّ سببه هذه الأيّام من الحلقات بعد المتابعة (يوم المتابعة واليوم الجاري لا يُعدّان). */
export const RETURN_AFTER_CLASS_DAYS = 5;

export interface Flagged {
  studentId: string;
  reasons: FollowReason[];
  /** بداية السبب الحاليّ متى عُرفت: بها يُعلم أنّه انقطع ثمّ تكرّر. */
  startedOn?: Partial<Record<FollowReason, string>>;
}
export interface LastFollowUp {
  on: string; by: string; note: string | null;
  /** ما زال من أسبابه التي توبع لأجلها سبب. */
  same: boolean;
}

const nameOf = async (ids: string[], db: PrismaClient) =>
  new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]));

/** القائمة بلا من توبع ولم يحن رجوعه، ومع كلّ من عاد متابعتُه السابقة. */
export async function openFollowUps<T extends Flagged>(rows: T[], today: string, calendar: ClassCalendar, db: PrismaClient = prisma): Promise<(T & { followed: LastFollowUp | null })[]> {
  const done = await db.followUpDone.findMany({
    where: { studentId: { in: rows.map((r) => r.studentId) }, undoneAt: null }, orderBy: { createdAt: "desc" }, distinct: ["studentId"],
  });
  const last = new Map(done.map((d) => [d.studentId, d]));
  const names = await nameOf(done.map((d) => d.doneBy), db);
  const daysSince = (on: string) => {
    let n = 0;
    for (let d = addDays(on, 1); d < today && n < RETURN_AFTER_CLASS_DAYS; d = addDays(d, 1)) if (calendar.isClassDay(d)) n++;
    return n;
  };
  return rows.flatMap((row): (T & { followed: LastFollowUp | null })[] => {
    const f = last.get(row.studentId);
    if (!f) return [{ ...row, followed: null }];
    const on = makkahDayDate(f.createdAt);
    const back = row.reasons.some((r) => !f.reasons.includes(r) || (row.startedOn?.[r] ?? "") > on) || daysSince(on) >= RETURN_AFTER_CLASS_DAYS;
    return back ? [{ ...row, followed: { on, by: names.get(f.doneBy) ?? "—", note: f.note, same: row.reasons.some((r) => f.reasons.includes(r)) } }] : [];
  });
}

export interface FollowUpEntry { id: string; on: string; by: string; note: string | null; reasons: FollowReason[] }

/** متابعات الطالب، الأحدث أوّلاً، بلا ما تُراجع عنه. */
export async function studentFollowUps(studentId: string, take: number, db: PrismaClient = prisma): Promise<FollowUpEntry[]> {
  const rows = await db.followUpDone.findMany({ where: { studentId, undoneAt: null }, orderBy: { createdAt: "desc" }, take });
  const names = await nameOf(rows.map((r) => r.doneBy), db);
  return rows.map((r) => ({ id: r.id, on: makkahDayDate(r.createdAt), by: names.get(r.doneBy) ?? "—", note: r.note, reasons: r.reasons as FollowReason[] }));
}
