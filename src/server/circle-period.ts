/** استعراض الحلقة خلال مدّة: حضور كلّ طالبٍ في كلّ يوم حلقة، ونسب إنجازه. قراءةٌ فقط. */
import type { AdminMode } from "@/lib/admin-mode";
import { circleIn, enrolledIn } from "./admin-modes";
import { AttendanceStatus, QaidahEvalResult, Role, type PrismaClient } from "@prisma/client";

import { dayColumns } from "@/lib/date-order";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { classCalendar } from "./class-days";
import { PRESENT_STATUSES } from "./dashboard";
import { aerr } from "./errors";
import { approvedLeaves } from "./leave";

/** المدّة تنتهي باليوم: آخر ٧ أيّام، أو ٣٠، أو ٩٠. */
export const PERIOD_DAYS = { week: 7, month: 30, quarter: 90 } as const;
export type Period = keyof typeof PERIOD_DAYS;
export const isPeriod = (x: unknown): x is Period => typeof x === "string" && Object.hasOwn(PERIOD_DAYS, x);

export interface PeriodRate { done: number; of: number; pct: number | null }
export interface PeriodStudent {
  id: string;
  name: string;
  /** بترتيب `days`. null ⟵ لم يُرصد، ولا يُحسب غياباً. */
  marks: (AttendanceStatus | null)[];
  attendance: PeriodRate;
  hifz: PeriodRate;
  tarseekh: PeriodRate;
  murajaah: PeriodRate;
}
export interface CirclePeriod {
  circles: { id: string; name: string }[];
  circleId: string | null;
  today: string;
  /** أيّام الحلقات، الأحدث أوّلاً. */
  days: string[];
  students: PeriodStudent[];
}

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const rate = (done: number, of: number): PeriodRate => ({ done, of, pct: of ? Math.round((done / of) * 100) : null });

/** حلقات الجانب: المعلّم حلقاته الحاليّة، والمشرف والمدير كلّها. */
export function periodCircles(actor: { id: string; roles: Role[] }, mode: AdminMode, db: PrismaClient = prisma) {
  const manager = actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER);
  return db.circle.findMany({
    where: { deletedAt: null, ...circleIn(mode), ...(manager ? {} : { teachers: { some: { teacherId: actor.id, endedAt: null } } }) },
    select: { id: true, nameAr: true }, orderBy: { nameAr: "asc" },
  });
}

export async function getCirclePeriod(actor: { id: string; roles: Role[] }, circle: string | null, period: Period, mode: AdminMode, db: PrismaClient = prisma, now: Date = new Date()): Promise<CirclePeriod> {
  const circles = await periodCircles(actor, mode, db);
  if (circle && !circles.some((c) => c.id === circle)) throw aerr("sessionOwnStudentsOnly");
  const circleId = circle ?? circles[0]?.id ?? null;
  const today = makkahDayDate(now);
  const calendar = await classCalendar(db, now);
  const span = Array.from({ length: PERIOD_DAYS[period] }, (_, i) => addDays(today, -i));
  const days = dayColumns(span.filter((d) => calendar.isClassDay(d)), today);
  const out: CirclePeriod = { circles: circles.map((c) => ({ id: c.id, name: c.nameAr })), circleId, today, days, students: [] };
  if (!circleId) return out;

  const enrollments = await db.enrollment.findMany({
    where: { circleId, student: { deletedAt: null, enrollments: { some: { circleId, ...enrolledIn(mode) } } } },
    select: { studentId: true, startedAt: true, student: { select: { user: { select: { nameAsInId: true } } } } },
  });
  // أوّل يومٍ له في هذه الحلقة: ما قبله ليس من سجلّها.
  const members = new Map<string, { name: string; since: string }>();
  for (const e of enrollments) {
    const since = makkahDayDate(e.startedAt), had = members.get(e.studentId);
    members.set(e.studentId, { name: e.student.user.nameAsInId, since: had && had.since < since ? had.since : since });
  }
  const ids = [...members.keys()];
  const where = { studentId: { in: ids }, date: { in: days.map((d) => new Date(`${d}T00:00:00Z`)) } };
  const [attendance, sessions, evals, leaveFor] = await Promise.all([
    db.attendance.findMany({ where: { ...where, circleId }, select: { studentId: true, date: true, status: true } }),
    db.dailySession.findMany({ where, select: { studentId: true, date: true, hifzMastered: true, tarseekhDone: true, murajaahDone: true } }),
    db.qaidahDailyEval.findMany({ where: { ...where, result: { not: QaidahEvalResult.DEFERRED } }, select: { studentId: true, date: true, result: true } }),
    approvedLeaves(ids, db),
  ]);
  const by = <T extends { studentId: string; date: Date }>(rows: T[]) => new Map(rows.map((r) => [`${r.studentId}:${iso(r.date)}`, r]));
  const att = by(attendance), sess = by(sessions), ev = by(evals);

  out.students = [...members].map(([id, { name, since }]): PeriodStudent => {
    const marks = days.map((d) => att.get(`${id}:${d}`)?.status ?? (d >= since && leaveFor(id, d) ? AttendanceStatus.PRE_EXCUSED : null));
    const recorded = marks.filter((m) => m !== null);
    // ما رُصد له فيه شيء: حضورٌ أو تسميع.
    const own = days.flatMap((d, i) => {
      const s = sess.get(`${id}:${d}`), e = ev.get(`${id}:${d}`);
      if (marks[i] === null && (d < since || (!s && !e))) return [];
      return [{ hifz: s?.hifzMastered ?? (e ? e.result === QaidahEvalResult.MASTERED : null), tarseekh: s?.tarseekhDone ?? null, murajaah: s?.murajaahDone ?? null }];
    });
    // ما لم يُسجَّل له قطّ في المدّة (كالترسيخ لطالب القاعدة) بلا نسبة، لا صفر.
    const of = (k: "hifz" | "tarseekh" | "murajaah") => (own.some((x) => x[k] !== null) ? rate(own.filter((x) => x[k]).length, own.length) : rate(0, 0));
    return {
      id, name, marks,
      attendance: rate(recorded.filter((m) => PRESENT_STATUSES.includes(m)).length, recorded.length),
      hifz: of("hifz"), tarseekh: of("tarseekh"), murajaah: of("murajaah"),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return out;
}
