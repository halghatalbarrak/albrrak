import { studentIn } from "./admin-modes";
import { QaidahEvalResult, type PrismaClient } from "@prisma/client";
import { addDays, hijriMonthDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { classCalendar } from "./class-days";
import { PRESENT_STATUSES } from "./dashboard";

// ═══════════════ مقارنة الحلقات ═══════════════
// النسبة = ما تحقّق ÷ (طلاب الحلقة × أيّامها المرفوعة). يوم الإجازة لا يُعدّ، واليوم الذي لم يُرفع لا يُعدّ
// صفراً بل يُذكر عدده بجوار الحلقة. والطالب يُعدّ في الأيّام التي كان فيها في الحلقة.

export const COMPARE_METRICS = ["attendance", "hifz", "tarseekh", "murajaah"] as const;
export type CompareMetric = (typeof COMPARE_METRICS)[number];
export interface CompareCircle {
  circleId: string; name: string;
  /** أيّام الحلقات التي مضت من المدّة، والمرفوع منها. */
  classDays: number; uploadedDays: number;
  /** النسبة، والتغيّر بالنقاط المئويّة عن المدّة السابقة. null ⟵ لا رفع. */
  pct: Record<CompareMetric, number | null>;
  change: Record<CompareMetric, number | null>;
}
export interface CirclesComparison { week: CompareCircle[]; month: CompareCircle[] }

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const span = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(from, i));

export async function getCirclesComparison(circles: { id: string; nameAr: string }[], now: Date = new Date(), db: PrismaClient = prisma): Promise<CirclesComparison> {
  const today = makkahDayDate(now);
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const month = hijriMonthDays(today);
  const periods = { week: span(sunday, 7), lastWeek: span(addDays(sunday, -7), 7), month, lastMonth: hijriMonthDays(addDays(month[0], -1)) };
  const from = [periods.lastWeek[0], periods.lastMonth[0]].sort()[0];
  const range = { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) };
  const calendar = await classCalendar(db, now);

  const enrollments = await db.enrollment.findMany({
    where: { circleId: { in: circles.map((c) => c.id) }, student: { deletedAt: null, ...studentIn("circles") }, OR: [{ endedAt: null }, { endedAt: { gte: range.gte } }] },
    select: { studentId: true, circleId: true, startedAt: true, endedAt: true },
  });
  const where = { studentId: { in: [...new Set(enrollments.map((e) => e.studentId))] }, date: calendar.dates(range) };
  const [attendance, sessions, evals] = await Promise.all([
    db.attendance.findMany({ where, select: { studentId: true, date: true, status: true } }),
    db.dailySession.findMany({ where, select: { studentId: true, date: true, hifzMastered: true, tarseekhDone: true, murajaahDone: true } }),
    db.qaidahDailyEval.findMany({ where: { ...where, result: { not: QaidahEvalResult.DEFERRED } }, select: { studentId: true, date: true, result: true } }),
  ]);

  // لكلّ (طالب، يوم) ما تحقّق له. وجود المفتاح يعني أنّ شيئاً سُجّل.
  const done = new Map<string, Partial<Record<CompareMetric, boolean>>>();
  const put = (r: { studentId: string; date: Date }, v: Partial<Record<CompareMetric, boolean>>) => {
    const k = `${r.studentId}:${iso(r.date)}`;
    done.set(k, { ...done.get(k), ...v });
  };
  for (const e of evals) put(e, { hifz: e.result === QaidahEvalResult.MASTERED });
  for (const x of sessions) put(x, { ...(x.hifzMastered === null ? {} : { hifz: x.hifzMastered }), tarseekh: x.tarseekhDone === true, murajaah: x.murajaahDone === true });
  for (const a of attendance) put(a, { attendance: PRESENT_STATUSES.includes(a.status) });

  const measure = (circleId: string, days: string[]) => {
    const mine = enrollments.filter((e) => e.circleId === circleId);
    const classDays = days.filter((d) => d <= today && calendar.isClassDay(d));
    const n: Record<CompareMetric, number> = { attendance: 0, hifz: 0, tarseekh: 0, murajaah: 0 };
    let expected = 0, uploadedDays = 0;
    for (const d of classDays) {
      const members = [...new Set(mine.filter((e) => makkahDayDate(e.startedAt) <= d && (!e.endedAt || makkahDayDate(e.endedAt) > d)).map((e) => e.studentId))];
      const rows = members.flatMap((id) => done.get(`${id}:${d}`) ?? []);
      if (!rows.length) continue;
      uploadedDays++;
      expected += members.length;
      for (const m of COMPARE_METRICS) n[m] += rows.filter((r) => r[m]).length;
    }
    const of = (m: CompareMetric) => (expected ? Math.round((n[m] / expected) * 100) : null);
    return { classDays: classDays.length, uploadedDays, pct: { attendance: of("attendance"), hifz: of("hifz"), tarseekh: of("tarseekh"), murajaah: of("murajaah") } };
  };
  const compare = (current: string[], previous: string[]): CompareCircle[] => circles
    .filter((c) => enrollments.some((e) => e.circleId === c.id && !e.endedAt))
    .map((c) => {
      const a = measure(c.id, current), b = measure(c.id, previous);
      const diff = (m: CompareMetric) => (a.pct[m] === null || b.pct[m] === null ? null : a.pct[m] - b.pct[m]);
      return { circleId: c.id, name: c.nameAr, ...a, change: { attendance: diff("attendance"), hifz: diff("hifz"), tarseekh: diff("tarseekh"), murajaah: diff("murajaah") } };
    });
  return { week: compare(periods.week, periods.lastWeek), month: compare(periods.month, periods.lastMonth) };
}
