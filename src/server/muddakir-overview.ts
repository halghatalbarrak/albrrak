import { MuddakirDayStatus, MuddakirRequestStatus, type MuddakirPhase, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/muddakir";
import { dayShift } from "./muddakir-day";
import { listMuddakirHafiz, listSupervisorsWithLoad, type SupervisorRow } from "./muddakir-enrollment";
import { hafizDays, isDone, isMissed } from "./muddakir-history";

// رئيسيّة وضع «المُدَّكِر»: ورد اليوم، والمتأخّرون، والحفّاظ، والمشرفون. لا شيء هنا من أرقام الحلقات.

/** نافذة المتأخّرين: آخر سبعة أيّامٍ مضت (البرنامج سبعة أيّامٍ في الأسبوع). */
export const LATE_WINDOW = 7;

export interface OverviewHafiz {
  studentId: string; name: string; stage: number; phase: MuddakirPhase; supervisorName: string | null;
  /** ورد اليوم: أتمّ، أو معذور، أو لم يُتمّ بعد. */
  today: "done" | "excused" | "open";
  /** أيّامٌ من السبعة الماضية لم يُتمّ وردها، ومنها ما لم يُسجَّل فيه شيء. */
  missed: number; unrecorded: number;
}
export interface MuddakirOverview { today: string; hafiz: OverviewHafiz[]; supervisors: SupervisorRow[]; pendingRequests: number }

export async function getMuddakirOverview(db: PrismaClient = prisma, now: Date = new Date()): Promise<MuddakirOverview> {
  const today = makkahDayDate(now);
  const [hafiz, supervisors, pendingRequests] = await Promise.all([
    listMuddakirHafiz(db), listSupervisorsWithLoad(db), db.muddakirAdminRequest.count({ where: { status: MuddakirRequestStatus.PENDING } }),
  ]);
  const phases = new Map((await db.muddakirProfile.findMany({ where: { studentId: { in: hafiz.map((h) => h.studentId) } }, select: { studentId: true, phase: true } })).map((p) => [p.studentId, p.phase]));
  const rows = await Promise.all(hafiz.map(async (h): Promise<OverviewHafiz> => {
    const days = await hafizDays(h.studentId, dayShift(today, -LATE_WINDOW), db, now);
    const mine = days.find((d) => d.date === today)?.status ?? MuddakirDayStatus.OPEN;
    const past = days.filter((d) => d.date < today);
    return {
      studentId: h.studentId, name: h.name, stage: h.stage, phase: phases.get(h.studentId)!, supervisorName: h.supervisorName,
      today: isDone(mine) ? "done" : mine === MuddakirDayStatus.EXCUSED ? "excused" : "open",
      missed: past.filter((d) => isMissed(d.status)).length, unrecorded: past.filter((d) => d.status === "UNRECORDED").length,
    };
  }));
  return { today, hafiz: rows, supervisors, pendingRequests };
}
