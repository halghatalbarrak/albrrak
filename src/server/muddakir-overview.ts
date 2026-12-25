import { MuddakirDayStatus, MuddakirRequestStatus, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/muddakir";
import { phoneForWhatsapp } from "./login-links";
import { NEXT_QURAN_DAY } from "./muddakir-config";
import { dateVal, dayShift } from "./muddakir-day";
import { listMuddakirHafiz, listSupervisorsWithLoad, type SupervisorRow } from "./muddakir-enrollment";
import { hafizDays, isDone, isMissed } from "./muddakir-history";
import { muddakirProgramId } from "./muddakir-profile";
import { getProgramSetting } from "./settings";

// «نظرة عامّة» لمدير مُدَّكِر: ما يحتاج قراره، فورد اليوم، فالأسبوع، فمن يحتاج متابعته، فاليوم القرآنيّ
// القادم. المعلّقون مؤقّتاً خارجها. ولا شيء هنا من أرقام الحلقات.

/** نافذة المتابعة: آخر سبعة أيّامٍ مضت (البرنامج سبعة أيّامٍ في الأسبوع). */
export const LATE_WINDOW = 7;

export interface OverviewHafiz {
  studentId: string; name: string;
  /** ورد اليوم: أتمّ، أو معذور، أو لم يُتمّ بعد. */
  today: "done" | "excused" | "open";
}
export interface FollowRow {
  studentId: string; name: string; supervisorName: string | null;
  /** أيّامٌ من السبعة الماضية لم يُتمّ وردها، ومنها ما لم يُسجَّل فيه شيء. */
  missed: number; unrecorded: number;
  /** أعذاره هذا الشهر إن جاوزت الحدّ الشهريّ. */
  excuses: { used: number; limit: number } | null;
  /** لمدير البرنامج وحده: جوال الحافظ لواتساب. */
  phone: string | null;
}
export interface MuddakirOverview {
  today: string;
  hafiz: OverviewHafiz[];
  unassigned: { studentId: string; userId: string; name: string }[];
  supervisors: SupervisorRow[];
  pendingRequests: number;
  /** أسبوع اليوم من الأحد إلى السبت: من أتمّ ورد كلّ يوم. اليوم الذي لم يأتِ null. */
  week: { date: string; done: number | null }[];
  /** من أتمّ في الأسبوع الماضي إلى مثل هذا اليوم. null: لم يكن فيه حافظ. */
  lastWeek: number | null;
  follow: FollowRow[];
  quranDay: { open: boolean; next: string | null };
}

/** موعد اليوم القرآنيّ القادم كما حدّده المدير؛ وما مضى أو أُقيم ليس قادماً. */
async function quranDayNext(db: PrismaClient, programId: string, today: string): Promise<MuddakirOverview["quranDay"]> {
  const [saved, last] = await Promise.all([getProgramSetting(programId, NEXT_QURAN_DAY, db), db.quranDay.findFirst({ orderBy: { openedAt: "desc" }, select: { openedAt: true, closedAt: true } })]);
  const next = typeof saved === "string" && saved >= today && !(last?.closedAt && makkahDayDate(last.openedAt) >= saved) ? saved : null;
  return { open: !!last && !last.closedAt, next };
}

export async function getMuddakirOverview(db: PrismaClient = prisma, now: Date = new Date(), contact = true): Promise<MuddakirOverview> {
  const today = makkahDayDate(now);
  const weekStart = dayShift(today, -dateVal(today).getUTCDay());
  const programId = await muddakirProgramId(db);
  const [all, supervisors, pendingRequests, quranDay, limitSetting] = await Promise.all([
    listMuddakirHafiz(db), listSupervisorsWithLoad(db), db.muddakirAdminRequest.count({ where: { status: MuddakirRequestStatus.PENDING } }),
    quranDayNext(db, programId, today), getProgramSetting(programId, "monthlyExcuseLimit", db),
  ]);
  const hafiz = all.filter((h) => !h.paused);
  const ids = hafiz.map((h) => h.studentId);
  const [people, excuses] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, user: { select: { phone: true } } } }),
    db.muddakirDay.groupBy({ by: ["studentId"], where: { studentId: { in: ids }, excuseReason: { not: null }, dayDate: { gte: dateVal(`${today.slice(0, 7)}-01`), lte: dateVal(today) } }, _count: { _all: true } }),
  ]);
  const personOf = new Map(people.map((p) => [p.id, p]));
  const usedOf = new Map(excuses.map((e) => [e.studentId, e._count._all]));
  const limit = typeof limitSetting === "number" && limitSetting > 0 ? limitSetting : null;

  const doneOn = new Map<string, number>(), seenOn = new Set<string>();
  const from = dayShift(weekStart, -7);
  const rows = await Promise.all(hafiz.map(async (h) => {
    const days = await hafizDays(h.studentId, from, db, now);
    for (const d of days) { seenOn.add(d.date); if (isDone(d.status)) doneOn.set(d.date, (doneOn.get(d.date) ?? 0) + 1); }
    const mine = days.find((d) => d.date === today)?.status ?? MuddakirDayStatus.OPEN;
    const past = days.filter((d) => d.date < today && d.date >= dayShift(today, -LATE_WINDOW));
    const used = usedOf.get(h.studentId) ?? 0;
    return {
      today: { studentId: h.studentId, name: h.name, today: isDone(mine) ? "done" : mine === MuddakirDayStatus.EXCUSED ? "excused" : "open" } satisfies OverviewHafiz as OverviewHafiz,
      follow: {
        studentId: h.studentId, name: h.name, supervisorName: h.supervisorName,
        missed: past.filter((d) => isMissed(d.status)).length, unrecorded: past.filter((d) => d.status === "UNRECORDED").length,
        excuses: limit && used > limit ? { used, limit } : null,
        phone: contact ? phoneForWhatsapp(personOf.get(h.studentId)?.user.phone ?? "") : null,
      } satisfies FollowRow,
    };
  }));
  const lastWeekDays = Array.from({ length: 7 }, (_, i) => dayShift(from, i)).filter((d) => d <= dayShift(today, -7));
  return {
    today,
    hafiz: rows.map((r) => r.today),
    unassigned: hafiz.filter((h) => !h.supervisorId).map((h) => ({ studentId: h.studentId, userId: personOf.get(h.studentId)?.userId ?? "", name: h.name })),
    supervisors, pendingRequests,
    week: Array.from({ length: 7 }, (_, i) => dayShift(weekStart, i)).map((date) => ({ date, done: date <= today ? doneOn.get(date) ?? 0 : null })),
    lastWeek: lastWeekDays.some((d) => seenOn.has(d)) ? lastWeekDays.reduce((a, d) => a + (doneOn.get(d) ?? 0), 0) : null,
    follow: rows.map((r) => r.follow).filter((f) => f.missed > 0 || f.excuses).sort((a, b) => b.missed - a.missed || a.name.localeCompare(b.name, "ar")),
    quranDay,
  };
}
