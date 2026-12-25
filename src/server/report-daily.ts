import { type Prisma, type PrismaClient, AttendanceStatus, MuddakirDayStatus, QaidahEvalResult } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { makkahDayStart, makkahDayDate } from "@/lib/makkah-day";
import { CIRCLES_MODE, enrolledIn } from "./admin-modes";
import { classCalendar } from "./class-days";
import { approvedLeaves } from "./leave";
import { suspendedDays } from "./quran-day-suspension";

// ─── حلقات اليوم ─────────────────────────────────────────────────────────────

export interface CircleDayStudent {
  studentId: string;
  name: string;
  attendanceStatus: AttendanceStatus | null;
  /** أتقن درسه (حفظاً أو قاعدةً)، أو لم يتقنه، أو null إن لم يُسجَّل. */
  hifzMastered: boolean | null;
  tarseekhDone: boolean | null;
  murajaahDone: boolean | null;
  murajaahCount: number | null;
}

/** حلقةٌ في يوم: كلّ عددٍ منها من أصل `total` = طلاب الحلقة. */
export interface CircleDay {
  circleId: string;
  circleName: string;
  total: number;
  attended: number;
  mastered: number;
  tarseekh: number;
  murajaah: number;
  /** سُجّل فيها شيءٌ في ذلك اليوم. */
  uploaded: boolean;
  students: CircleDayStudent[];
}

export interface CirclesDayReport { kind: "circles"; date: string; circles: CircleDay[] }

const ATTENDED: AttendanceStatus[] = [AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.LEFT_EARLY];

const circlesOf = (teacherId: string | null) =>
  (teacherId ? { deletedAt: null, teachers: { some: { teacherId, endedAt: null } } } : CIRCLES_MODE) satisfies Prisma.CircleWhereInput;

/** عدد ما يعرضه التقرير: حلقاتٌ فيها طلاب. */
export const countCirclesDay = (teacherId: string | null, db: PrismaClient = prisma): Promise<number> =>
  db.circle.count({ where: { ...circlesOf(teacherId), enrollments: { some: { ...enrolledIn("circles"), student: { deletedAt: null } } } } });

/** حلقات المعلّم وحده، أو كلّ الحلقات للإدارة (teacherId = null). */
export async function getCirclesDay(teacherId: string | null, date: string, db: PrismaClient = prisma): Promise<CirclesDayReport> {
  const day = makkahDayStart(new Date(`${date}T12:00:00+03:00`));
  const circles = await db.circle.findMany({
    where: circlesOf(teacherId),
    orderBy: { nameAr: "asc" },
    select: {
      id: true, nameAr: true,
      enrollments: { where: { ...enrolledIn("circles"), student: { deletedAt: null } }, select: { studentId: true, student: { select: { user: { select: { nameAsInId: true } } } } } },
    },
  });
  const ids = [...new Set(circles.flatMap((c) => c.enrollments.map((e) => e.studentId)))];
  const mine = { studentId: { in: ids }, date: day };
  const [attendance, sessions, evals, leaveFor] = await Promise.all([
    db.attendance.findMany({ where: mine, select: { studentId: true, status: true } }),
    db.dailySession.findMany({ where: mine, select: { studentId: true, hifzMastered: true, tarseekhDone: true, murajaahDone: true, murajaahCount: true } }),
    db.qaidahDailyEval.findMany({ where: mine, select: { studentId: true, result: true } }),
    approvedLeaves(ids, db),
  ]);
  const status = new Map(attendance.map((a) => [a.studentId, a.status]));
  const session = new Map(sessions.map((x) => [x.studentId, x]));
  const lesson = new Map(evals.filter((e) => e.result !== QaidahEvalResult.DEFERRED).map((e) => [e.studentId, e.result === QaidahEvalResult.MASTERED]));

  return {
    kind: "circles", date,
    circles: circles.filter((c) => c.enrollments.length > 0).map((c) => {
      const names = new Map(c.enrollments.map((e) => [e.studentId, e.student.user.nameAsInId]));
      const students = [...names].map(([studentId, name]): CircleDayStudent => {
        const x = session.get(studentId);
        return {
          studentId, name,
          attendanceStatus: status.get(studentId) ?? (leaveFor(studentId, date) ? AttendanceStatus.PRE_EXCUSED : null),
          hifzMastered: x?.hifzMastered ?? lesson.get(studentId) ?? null,
          tarseekhDone: x?.tarseekhDone ?? null, murajaahDone: x?.murajaahDone ?? null, murajaahCount: x?.murajaahCount ?? null,
        };
      }).sort((a, b) => a.name.localeCompare(b.name, "ar"));
      const count = (ok: (x: CircleDayStudent) => boolean) => students.filter(ok).length;
      return {
        circleId: c.id, circleName: c.nameAr, total: students.length,
        attended: count((x) => !!x.attendanceStatus && ATTENDED.includes(x.attendanceStatus)),
        mastered: count((x) => x.hifzMastered === true),
        tarseekh: count((x) => x.tarseekhDone === true),
        murajaah: count((x) => x.murajaahDone === true),
        uploaded: students.some((x) => status.has(x.studentId) || session.has(x.studentId) || lesson.has(x.studentId)),
        students,
      };
    }),
  };
}

// ─── تقرير الطالب ────────────────────────────────────────────────────────────

export interface StudentDailyReport {
  kind: "student";
  date: string;
  attendanceStatus: AttendanceStatus | null;
  hifzRange: string | null;
  hifzAttempts: number | null;
  tarseekhDone: boolean | null;
  murajaahDone: boolean | null;
  pointsToday: number;
}

export async function getStudentReport(
  studentUserId: string,
  date: string,
  db: PrismaClient = prisma,
): Promise<StudentDailyReport> {
  const dayStart = makkahDayStart(new Date(`${date}T12:00:00+03:00`));

  const student = await db.student.findFirst({
    where: { userId: studentUserId, deletedAt: null },
    select: { id: true },
  });

  if (!student) {
    return { kind: "student", date, attendanceStatus: null, hifzRange: null, hifzAttempts: null, tarseekhDone: null, murajaahDone: null, pointsToday: 0 };
  }

  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const calendar = await classCalendar(db);
  const [att, sess, txns] = await Promise.all([
    db.attendance.findFirst({ where: { studentId: student.id, date: calendar.dates({ gte: dayStart, lte: dayStart }) }, select: { status: true } }),
    db.dailySession.findFirst({ where: { studentId: student.id, date: calendar.dates({ gte: dayStart, lte: dayStart }) }, select: { hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true, hifzAttempts: true, tarseekhDone: true, murajaahDone: true } }),
    db.pointTransaction.findMany({ where: { studentId: student.id, createdAt: { gte: dayStart, lt: dayEnd } }, select: { amount: true } }),
  ]);

  const hifzRange =
    sess?.hifzFromSurah != null && sess.hifzToSurah != null
      ? `${sess.hifzFromSurah}:${sess.hifzFromAyah ?? 1} → ${sess.hifzToSurah}:${sess.hifzToAyah ?? 1}`
      : null;

  return {
    kind: "student",
    date,
    attendanceStatus: att?.status ?? null,
    hifzRange,
    hifzAttempts: sess?.hifzAttempts ?? null,
    tarseekhDone: sess?.tarseekhDone ?? null,
    murajaahDone: sess?.murajaahDone ?? null,
    pointsToday: txns.reduce((s, t) => s + t.amount, 0),
  };
}

// ─── تقرير مُدّكِر ────────────────────────────────────────────────────────────

export interface MuddakirHafizRow {
  studentId: string;
  name: string;
  dayStatus: MuddakirDayStatus | null;
  newPages: string | null;
  ribatDone: boolean | null;
  reviewDone: boolean | null;
}

export interface MuddakirDailyReport {
  kind: "muddakir";
  date: string;
  total: number;
  completed: number;
  rows: MuddakirHafizRow[];
}

export async function getMuddakirReport(
  supervisorUserId: string,
  date: string,
  db: PrismaClient = prisma,
): Promise<MuddakirDailyReport> {
  const dayDate = makkahDayStart(new Date(`${date}T12:00:00+03:00`));

  const supervisions = await db.muddakirSupervision.findMany({
    where: { supervisorId: supervisorUserId, endedAt: null },
    select: { studentId: true },
  });

  const studentIds = supervisions.map((s) => s.studentId);
  if (studentIds.length === 0) return { kind: "muddakir", date, total: 0, completed: 0, rows: [] };

  const [suspended, students, days] = await Promise.all([
    suspendedDays(db, studentIds),
    db.student.findMany({
      where: { id: { in: studentIds } },
      select: { id: true, user: { select: { nameAsInId: true } } },
    }),
    db.muddakirDay.findMany({
      where: { studentId: { in: studentIds }, dayDate },
      select: { studentId: true, status: true, newFromPage: true, newToPage: true, ribatDone: true, reviewDone: true },
    }),
  ]);

  const nameMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  const dayMap = new Map(days.map((d) => [d.studentId, d]));

  const rows: MuddakirHafizRow[] = studentIds.map((sid) => {
    const d = dayMap.get(sid);
    return {
      studentId: sid,
      name: nameMap.get(sid) ?? sid,
      dayStatus: suspended(sid, date) && d?.status !== MuddakirDayStatus.COMPLETE ? MuddakirDayStatus.EXCUSED : d?.status ?? null,
      newPages: d?.newFromPage != null && d.newToPage != null ? `${d.newFromPage} → ${d.newToPage}` : null,
      ribatDone: d?.ribatDone ?? null,
      reviewDone: d?.reviewDone ?? null,
    };
  });

  const completed = days.filter((d) => d.status === MuddakirDayStatus.COMPLETE).length;

  return { kind: "muddakir", date, total: studentIds.length, completed, rows };
}

export type DailyReport =
  | CirclesDayReport
  | StudentDailyReport
  | MuddakirDailyReport;

export function reportToday(): string {
  return makkahDayDate(new Date());
}

export async function isActiveMuddakirSupervisor(userId: string, db: PrismaClient = prisma): Promise<boolean> {
  const count = await db.muddakirSupervision.count({ where: { supervisorId: userId, endedAt: null } });
  return count > 0;
}
