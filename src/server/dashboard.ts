/**
 * لوحة عمل المدير — منطق الخادم.
 * النطاق بالدور: مدير/مشرف كامل · معلّم حلقته فقط · مانح مجمَّع بلا أسماء.
 */
import { estimateKhatmDates, type KhatmResult } from "./estimate-khatm";
import {
  AttendanceStatus,
  PrismaClient,
  Role,
  StudentState,
} from "@prisma/client";
import { makkahDayDate, makkahDayStart } from "@/lib/makkah-day";
import { addDays } from "@/lib/hijri-month";
import { isLateKhatm } from "@/lib/hijri-span";
import { surahName } from "@/lib/surah-names";
import { prisma as defaultPrisma } from "@/lib/prisma";
import { CIRCLES_MODE, enrolledIn, studentIn } from "./admin-modes";
import { classCalendar, type ClassCalendar } from "./class-days";
import { openFollowUps, type LastFollowUp } from "./follow-ups";
import { restartsSince } from "./maraqi-phase";

// ─── الثوابت ─────────────────────────────────────────────────────────────────

const ACTIVE_STATES: StudentState[] = [
  StudentState.IN_QAIDAH,
  StudentState.AWAITING_PACE_TEST,
  StudentState.PACE_RETEST_SCHEDULED,
  StudentState.IN_MARAQI,
  StudentState.COMPLETED,
];

const IN_MARAQI_STATES: StudentState[] = [
  StudentState.IN_MARAQI,
];

export const PRESENT_STATUSES: AttendanceStatus[] = [
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.LEFT_EARLY,
];

/** آخر N يوم حلقةٍ قبل اليوم (بما فيه اليوم إن كان منها). */
function lastNClassDays(today: Date, n: number, calendar: ClassCalendar): Date[] {
  const days: Date[] = [];
  const d = new Date(today);
  while (days.length < n) {
    if (calendar.isClassDay(d)) days.push(new Date(d));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return days;
}

// ─── الأنواع ──────────────────────────────────────────────────────────────────

export type FollowUpCode =
  | "ABSENT_CONSECUTIVE"
  | "REPEATED_SECTION"
  | "NO_HIFZ_PROGRESS"
  | "NO_GUARDIAN"
  | "NO_TRACK"
  | "AWAITING_PACE"
  | "KHATM_DELAYED";

export interface FollowUpStudent {
  studentId: string;
  userId: string;
  name: string;
  reasons: FollowUpCode[];
  /** أيّام الحلقات (بلا إجازات) التي غابها متتاليةً بلا عذرٍ إلى آخر ما رُصد. */
  absentDays: number;
  /** أيّام الحلقات منذ آخر حفظٍ جديد، أو منذ التحاقه إن لم يحفظ. */
  daysWithoutHifz: number;
  /** بطاقة ختمته، لمن في مراقي. */
  khatm: KhatmResult | null;
  /** بداية السبب الحاليّ متى عُرفت. */
  startedOn: Partial<Record<FollowUpCode, string>>;
  circleId: string;
  circleName: string;
  teacherName: string;
}

export interface TodayCircleCard {
  circleId: string;
  circleName: string;
  teacherName: string;
  teacherUserId: string;
  present: number;
  total: number;
  recited: number;
  notRecited: number;
  opened: boolean;
}

export interface StudentRow {
  studentId: string;
  userId: string;
  name: string;
  circleId: string;
  circleName: string;
  teacherName: string;
  currentSurahNum: number | null;
  currentAyahNum: number | null;
  currentSurahName: string | null;
  maraqiStage: string | null;
  monthlyMasteredSessions: number;
  monthlyLines: number;
  transitionRate: number | null;
  circleAvgTransitionRate: number | null;
  attendancePct: number | null;
  masteryFirstAttemptPct: number | null;
  khatm: KhatmResult;
}

export interface CircleCompRow {
  circleId: string;
  circleName: string;
  teacherName: string;
  teacherUserId: string;
  studentCount: number;
  attendancePct: number | null;
  monthlyMasteredSessions: number;
  avgTransitionRate: number | null;
  masteryPct: number | null;
  struggling: number;
}

export interface ChartPoint {
  dateIso: string;
  hijriLabel: string;
  present: number;
  total: number;
  mastered: number;
}

export interface DashboardData {
  followUp: (FollowUpStudent & { followed: LastFollowUp | null })[];
  todayCircles: TodayCircleCard[];
  students: StudentRow[];
  circleComparison: CircleCompRow[];
  charts: ChartPoint[];
  donorMode: boolean;
  todayIso: string;
}

// ─── مساعدات الدور ────────────────────────────────────────────────────────────

function roleFlags(roles: Role[]) {
  const has = (r: Role) => roles.includes(r);
  const isAdmin = has(Role.SUPER_ADMIN) || has(Role.CIRCLE_MANAGER) || has(Role.TECH_ADMIN);
  const isTeacher = has(Role.TEACHER) && !isAdmin;
  const isDonor = has(Role.DONOR) && !isAdmin && !isTeacher;
  return { isAdmin, isTeacher, isDonor };
}

/** حلقات من تظهر له قائمة المتابعة: null للإدارة (كلّها)، وللمعلّم حلقاته، ولغيرهما لا شيء. */
export async function followUpScope(roles: Role[], actorId: string, db: PrismaClient): Promise<string[] | null> {
  const { isAdmin, isTeacher } = roleFlags(roles);
  return isAdmin ? null : isTeacher ? getTeacherCircleIds(actorId, db) : [];
}

async function getTeacherCircleIds(actorId: string, db: PrismaClient): Promise<string[]> {
  const rows = await db.circleTeacher.findMany({
    where: { teacherId: actorId, endedAt: null },
    select: { circleId: true },
  });
  return rows.map((r) => r.circleId);
}

// ─── جلب الحلقات وطلّابها ────────────────────────────────────────────────────

interface CircleInfo {
  id: string;
  nameAr: string;
  teacherName: string;
  teacherUserId: string;
}

async function getActiveCircles(
  circleIds: string[] | null,
  db: PrismaClient,
): Promise<CircleInfo[]> {
  const circles = await db.circle.findMany({
    where: {
      deletedAt: null,
      ...(circleIds ? { id: { in: circleIds } } : {}),
    },
    select: {
      id: true,
      nameAr: true,
      teachers: {
        where: { endedAt: null },
        select: { teacher: { select: { id: true, nameAsInId: true } } },
        take: 1,
      },
    },
    orderBy: { nameAr: "asc" },
  });
  return circles.map((c) => ({
    id: c.id,
    nameAr: c.nameAr,
    teacherName: c.teachers[0]?.teacher.nameAsInId ?? "—",
    teacherUserId: c.teachers[0]?.teacher.id ?? "",
  }));
}

export interface StudentBase {
  studentId: string;
  userId: string;
  name: string;
  state: StudentState;
  circleId: string;
  circleName: string;
  teacherName: string;
}

export async function getActiveStudentsInCircles(
  circleIds: string[] | null,
  db: PrismaClient,
): Promise<StudentBase[]> {
  const enrollments = await db.enrollment.findMany({
    where: {
      ...enrolledIn("circles"),
      circleId: circleIds ? { in: circleIds } : { not: null },
      student: {
        deletedAt: null,
        state: { in: ACTIVE_STATES },
      },
    },
    select: {
      circleId: true,
      circle: {
        select: {
          nameAr: true,
          teachers: {
            where: { endedAt: null },
            select: { teacher: { select: { id: true, nameAsInId: true } } },
            take: 1,
          },
        },
      },
      student: {
        select: {
          id: true,
          state: true,
          user: { select: { id: true, nameAsInId: true } },
        },
      },
    },
  });

  const seen = new Set<string>();
  const result: StudentBase[] = [];
  for (const e of enrollments) {
    if (!e.circleId || !e.circle || seen.has(e.student.id)) continue;
    seen.add(e.student.id);
    result.push({
      studentId: e.student.id,
      userId: e.student.user.id,
      name: e.student.user.nameAsInId,
      state: e.student.state,
      circleId: e.circleId,
      circleName: e.circle.nameAr,
      teacherName: e.circle.teachers[0]?.teacher.nameAsInId ?? "—",
    });
  }
  return result;
}

// ─── القسم ١: يحتاجون متابعة ─────────────────────────────────────────────────

export async function buildFollowUp(
  students: StudentBase[],
  today: Date,
  db: PrismaClient,
): Promise<FollowUpStudent[]> {
  if (students.length === 0) return [];

  const studentIds = students.map((s) => s.studentId);

  // آخر ١٤ يوم من التواريخ
  const fourteenDaysAgo = new Date(today);
  fourteenDaysAgo.setUTCDate(fourteenDaysAgo.getUTCDate() - 14);

  const calendar = await classCalendar(db, today);
  // جلب الحضور والجلسات دفعةً واحدة
  const [attRows, sessRows, trackRows, guardianCounts, paceWaitIds] = await Promise.all([
    db.attendance.findMany({
      where: { studentId: { in: studentIds }, date: calendar.dates({ gte: fourteenDaysAgo }) },
      select: { studentId: true, date: true, status: true },
      orderBy: { date: "desc" },
    }),
    db.dailySession.findMany({
      where: {
        studentId: { in: studentIds },
        date: calendar.dates({ gte: fourteenDaysAgo }),
        hifzFromSurah: { not: null },
      },
      select: {
        studentId: true, date: true,
        hifzFromSurah: true, hifzFromAyah: true,
        hifzAttempts: true, hifzMastered: true,
      },
      orderBy: { date: "desc" },
    }),
    db.trackAssignment.findMany({
      where: { studentId: { in: studentIds }, endedAt: null },
      select: { studentId: true },
    }),
    db.guardianLink.groupBy({
      by: ["studentId"],
      where: { studentId: { in: studentIds }, status: "ACTIVE" },
      _count: { guardianId: true },
    }),
    // طلّاب ينتظرون اختبار المستوى
    Promise.resolve(
      students
        .filter((s) => s.state === StudentState.AWAITING_PACE_TEST || s.state === StudentState.PACE_RETEST_SCHEDULED)
        .map((s) => s.studentId),
    ),
  ]);

  const attByStudent = new Map<string, { date: Date; status: AttendanceStatus }[]>();
  for (const a of attRows) {
    if (!attByStudent.has(a.studentId)) attByStudent.set(a.studentId, []);
    attByStudent.get(a.studentId)!.push(a);
  }

  const sessByStudent = new Map<string, typeof sessRows[0][]>();
  for (const s of sessRows) {
    if (!sessByStudent.has(s.studentId)) sessByStudent.set(s.studentId, []);
    sessByStudent.get(s.studentId)!.push(s);
  }

  const hasTrack = new Set(trackRows.map((t) => t.studentId));
  // البالغ (١٨ فأكثر) لا يحتاج وليّاً.
  const adults = new Set((await db.student.findMany({ where: { id: { in: studentIds }, user: { birthDate: { lte: new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate())) } } }, select: { id: true } })).map((s) => s.id));
  const hasGuardian = new Set(guardianCounts.filter((g) => g._count.guardianId > 0).map((g) => g.studentId));
  const paceWaitSet = new Set(paceWaitIds);
  const khatms = await estimateKhatmDates(students.filter((s) => IN_MARAQI_STATES.includes(s.state)).map((s) => s.studentId), today, db);

  // آخر ٧ أيّام دراسيّة
  const last7Days = lastNClassDays(makkahDayStart(today), 7, calendar);

  const result: FollowUpStudent[] = [];

  for (const s of students) {
    const reasons: FollowUpCode[] = [];
    const startedOn: FollowUpStudent["startedOn"] = {};

    // ١. غياب متتالٍ ≥ ٢ أيّام دراسيّة
    const window = new Set(last7Days.map((d) => d.getTime()));
    const consecutiveAbsent = absentStreak((attByStudent.get(s.studentId) ?? []).filter((a) => window.has(a.date.getTime())));
    if (consecutiveAbsent >= 2) reasons.push("ABSENT_CONSECUTIVE");

    // ٢. مقطع متكرّر (٣ محاولات فأكثر، نفس المقطع، يومَين فأكثر)
    const sess = sessByStudent.get(s.studentId) ?? [];
    const failedSess = sess.filter((x) => x.hifzMastered === false && (x.hifzAttempts ?? 0) >= 3);
    if (failedSess.length >= 2) {
      // تحقّق أنّ نفس المقطع (hifzFromSurah) متكرّر في يومَين مختلفَين
      const bySurah = new Map<number, Set<string>>();
      for (const f of failedSess) {
        if (f.hifzFromSurah == null) continue;
        if (!bySurah.has(f.hifzFromSurah)) bySurah.set(f.hifzFromSurah, new Set());
        bySurah.get(f.hifzFromSurah)!.add(makkahDayDate(f.date));
      }
      for (const days of bySurah.values()) {
        if (days.size >= 2) {
          reasons.push("REPEATED_SECTION");
          // أوّل تعثّرٍ بعد آخر إتقان.
          const mastered = sess.find((x) => x.hifzMastered)?.date ?? null;
          const first = failedSess.filter((x) => !mastered || x.date > mastered).at(-1);
          if (first) startedOn.REPEATED_SECTION = makkahDayDate(first.date);
          break;
        }
      }
    }

    // ٣. لا تقدّم ٧ أيام دراسيّة (IN_MARAQI فقط)
    if (IN_MARAQI_STATES.includes(s.state)) {
      const hasProgressInLast7 = last7Days.some((d) =>
        sess.some((x) => x.hifzFromSurah != null && x.date.getTime() === d.getTime()),
      );
      if (!hasProgressInLast7) reasons.push("NO_HIFZ_PROGRESS");
    }

    // ٤. إعداد ناقص
    if (!hasGuardian.has(s.studentId) && !adults.has(s.studentId)) reasons.push("NO_GUARDIAN");
    if (!hasTrack.has(s.studentId) && IN_MARAQI_STATES.includes(s.state)) reasons.push("NO_TRACK");
    if (paceWaitSet.has(s.studentId)) reasons.push("AWAITING_PACE");
    // ٥. تأخّر موعد ختمته أكثر من شهرٍ عمّا كان قبل ٣٠ يوماً
    const khatm = khatms.get(s.studentId) ?? null;
    if (khatm && isLateKhatm(khatm)) reasons.push("KHATM_DELAYED");

    if (reasons.length > 0) {
      result.push({
        studentId: s.studentId,
        userId: s.userId,
        name: s.name,
        reasons,
        absentDays: 0,
        daysWithoutHifz: 0,
        khatm,
        startedOn,
        circleId: s.circleId,
        circleName: s.circleName,
        teacherName: s.teacherName,
      });
    }
  }

  // العدد الحقيقيّ قد يجاوز الأيّام السبعة: يُحسب من السجلّ كلّه لمن ظهر في القائمة وحده.
  const flagged = (code: FollowUpCode) => result.filter((f) => f.reasons.includes(code)).map((f) => f.studentId);
  const stalled = flagged("NO_HIFZ_PROGRESS");
  const [absences, lastHifz, joined, tracks] = await Promise.all([
    db.attendance.findMany({ where: { studentId: { in: flagged("ABSENT_CONSECUTIVE") }, date: calendar.dates({ lte: makkahDayStart(today) }) }, select: { studentId: true, date: true, status: true }, orderBy: { date: "desc" } }),
    db.dailySession.groupBy({ by: ["studentId"], where: { studentId: { in: stalled }, hifzFromSurah: { not: null }, date: calendar.dates({ lte: makkahDayStart(today) }) }, _max: { date: true } }),
    db.enrollment.groupBy({ by: ["studentId"], where: { studentId: { in: stalled }, endedAt: null }, _min: { startedAt: true } }),
    db.trackAssignment.groupBy({ by: ["studentId"], where: { studentId: { in: flagged("NO_TRACK") } }, _max: { endedAt: true } }),
  ]);
  const todayIso = makkahDayDate(today);
  const lastOf = new Map(lastHifz.map((x) => [x.studentId, x._max.date]));
  const joinedOf = new Map(joined.map((x) => [x.studentId, x._min.startedAt]));
  for (const f of result) {
    const mine = absences.filter((a) => a.studentId === f.studentId);
    f.absentDays = absentStreak(mine);
    if (f.absentDays) f.startedOn.ABSENT_CONSECUTIVE = makkahDayDate(mine.filter((a) => a.status === AttendanceStatus.ABSENT_UNEXCUSED)[f.absentDays - 1]!.date);
    const untracked = tracks.find((x) => x.studentId === f.studentId)?._max.endedAt;
    if (untracked) f.startedOn.NO_TRACK = makkahDayDate(untracked);
    const last = lastOf.get(f.studentId), start = joinedOf.get(f.studentId);
    if (!last && !start) continue;
    // ما بين آخر حفظٍ واليوم؛ واليوم نفسه لم ينته فلا يُعدّ.
    for (let d = last ? addDays(makkahDayDate(last), 1) : makkahDayDate(start!); d < todayIso; d = addDays(d, 1)) if (calendar.isClassDay(d)) f.daysWithoutHifz++;
  }
  return result;
}

/** الغياب بلا عذرٍ من الأحدث: يقف عند أوّل يومٍ جاء فيه، ويتخطّى يوم العذر. */
function absentStreak(newestFirst: { status: AttendanceStatus }[]): number {
  let n = 0;
  for (const { status } of newestFirst) {
    if (status === AttendanceStatus.ABSENT_UNEXCUSED) n++;
    else if (status !== AttendanceStatus.ABSENT_EXCUSED && status !== AttendanceStatus.PRE_EXCUSED) break;
  }
  return n;
}

// ─── القسم ٢: اليوم في الحلقات ───────────────────────────────────────────────

async function buildTodayCircles(
  circles: CircleInfo[],
  today: Date,
  db: PrismaClient,
): Promise<TodayCircleCard[]> {
  const circleIds = circles.map((c) => c.id);
  if (circleIds.length === 0 || (await classCalendar(db, today)).noClass(today)) return [];

  const todayMs = makkahDayStart(today).getTime();
  const tomorrowMs = todayMs + 86_400_000;

  const [enrollCounts, attRows, sessRows] = await Promise.all([
    db.enrollment.groupBy({
      by: ["circleId"],
      where: {
        circleId: { in: circleIds },
        ...enrolledIn("circles"),
        student: { deletedAt: null, state: { in: ACTIVE_STATES } },
      },
      _count: { studentId: true },
    }),
    db.attendance.findMany({
      where: {
        circleId: { in: circleIds }, student: studentIn("circles"),
        date: { gte: new Date(todayMs), lt: new Date(tomorrowMs) },
      },
      select: { circleId: true, studentId: true, status: true },
    }),
    db.dailySession.findMany({
      where: {
        circleId: { in: circleIds }, student: studentIn("circles"),
        date: { gte: new Date(todayMs), lt: new Date(tomorrowMs) },
        hifzFromSurah: { not: null },
      },
      select: { circleId: true, studentId: true },
    }),
  ]);

  const enrollMap = new Map(enrollCounts.map((e) => [e.circleId, e._count.studentId]));

  return circles.map((c) => {
    const att = attRows.filter((a) => a.circleId === c.id);
    const sess = sessRows.filter((s) => s.circleId === c.id);
    const present = att.filter((a) => PRESENT_STATUSES.includes(a.status as AttendanceStatus)).length;
    const total = enrollMap.get(c.id) ?? 0;
    const reciters = new Set(sess.map((s) => s.studentId));
    const recited = reciters.size;
    const opened = att.length > 0 || sess.length > 0;
    return {
      circleId: c.id,
      circleName: c.nameAr,
      teacherName: c.teacherName,
      teacherUserId: c.teacherUserId,
      present,
      total,
      recited,
      notRecited: Math.max(0, present - recited),
      opened,
    };
  });
}

// ─── القسم ٣: جدول الطلاب ────────────────────────────────────────────────────

async function buildStudentsTable(
  students: StudentBase[],
  today: Date,
  db: PrismaClient,
): Promise<StudentRow[]> {
  if (students.length === 0) return [];

  const studentIds = students.map((s) => s.studentId);
  const todayIso = makkahDayDate(today);
  const monthStart = new Date(Date.UTC(
    parseInt(todayIso.slice(0, 4)),
    parseInt(todayIso.slice(5, 7)) - 1,
    1,
  ));
  const thirtyDaysAgo = new Date(makkahDayStart(today));
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);

  const calendar = await classCalendar(db, today);
  // جلب كل البيانات دفعةً واحدة
  const [placements, lastSessions, monthlySess, allSessForMastery, att30, tracks, stages] = await Promise.all([
    db.maraqiPlacement.findMany({
      where: { studentId: { in: studentIds } },
      select: { studentId: true, reachedSurah: true, reachedAyah: true },
    }),
    db.dailySession.findMany({
      where: {
        studentId: { in: studentIds },
        hifzToSurah: { not: null },
        hifzMastered: true,
      },
      select: { studentId: true, hifzToSurah: true, hifzToAyah: true, date: true },
      orderBy: { date: "desc" },
    }),
    db.dailySession.findMany({
      where: {
        studentId: { in: studentIds },
        date: calendar.dates({ gte: monthStart }),
        hifzMastered: true,
      },
      select: { studentId: true },
    }),
    db.dailySession.findMany({
      where: {
        studentId: { in: studentIds },
        date: calendar.dates(),
        hifzMastered: { not: null },
        hifzAttempts: { not: null },
      },
      select: { studentId: true, hifzMastered: true, hifzAttempts: true },
    }),
    db.attendance.findMany({
      where: { studentId: { in: studentIds }, date: calendar.dates({ gte: thirtyDaysAgo }) },
      select: { studentId: true, status: true },
    }),
    db.trackAssignment.findMany({
      where: { studentId: { in: studentIds }, endedAt: null },
      select: {
        studentId: true,
        track: { select: { linesPerDay: true } },
      },
    }),
    db.stageProgress.findMany({
      where: {
        studentId: { in: studentIds },
        state: { in: ["IN_PROGRESS", "AWAITING_HASAD", "REPAIRING"] },
      },
      select: { studentId: true, stage: { select: { nameAr: true } } },
      orderBy: { startedAt: "desc" },
    }),
  ]);

  // بناء خرائط
  const linesMap = new Map(tracks.map((t) => [t.studentId, t.track.linesPerDay]));

  // أبعد موضع لكل طالب
  const frontierMap = new Map<string, { surah: number; ayah: number }>();
  const restarts = await restartsSince(db, studentIds); // من أُعيد فجلساته بعد الإعادة وحدها
  for (const s of lastSessions) {
    if (s.hifzToSurah == null || s.date < (restarts.get(s.studentId) ?? s.date)) continue;
    const prev = frontierMap.get(s.studentId);
    if (!prev || s.hifzToSurah > prev.surah || (s.hifzToSurah === prev.surah && (s.hifzToAyah ?? 1) > prev.ayah)) {
      frontierMap.set(s.studentId, { surah: s.hifzToSurah, ayah: s.hifzToAyah ?? 1 });
    }
  }
  // MaraqiPlacement أيضاً مصدر للموضع
  for (const p of placements) {
    if (p.reachedSurah == null) continue;
    const prev = frontierMap.get(p.studentId);
    if (!prev || p.reachedSurah > prev.surah) {
      frontierMap.set(p.studentId, { surah: p.reachedSurah, ayah: p.reachedAyah ?? 1 });
    }
  }

  // الجلسات الشهريّة لكل طالب
  const monthlyMap = new Map<string, number>();
  for (const s of monthlySess) {
    monthlyMap.set(s.studentId, (monthlyMap.get(s.studentId) ?? 0) + 1);
  }

  // معدّل الإتقان من المحاولة الأولى
  const masteryMap = new Map<string, { first: number; total: number }>();
  for (const s of allSessForMastery) {
    if (s.hifzMastered === null) continue;
    if (!masteryMap.has(s.studentId)) masteryMap.set(s.studentId, { first: 0, total: 0 });
    const m = masteryMap.get(s.studentId)!;
    if (s.hifzMastered) {
      m.total++;
      if ((s.hifzAttempts ?? 2) === 1) m.first++;
    }
  }

  // نسبة الحضور
  const attMap = new Map<string, { present: number; total: number }>();
  for (const a of att30) {
    if (!attMap.has(a.studentId)) attMap.set(a.studentId, { present: 0, total: 0 });
    const m = attMap.get(a.studentId)!;
    m.total++;
    if (PRESENT_STATUSES.includes(a.status as AttendanceStatus)) m.present++;
  }

  // مرحلة مراقي
  const stageMap = new Map(stages.map((s) => [s.studentId, s.stage.nameAr]));

  const khatms = await estimateKhatmDates(students.map((s) => s.studentId), new Date(), db);

  // بناء الصفوف
  const rows: StudentRow[] = students.map((s) => {
    const frontier = frontierMap.get(s.studentId);
    const monthlyCount = monthlyMap.get(s.studentId) ?? 0;
    const linesPerDay = linesMap.get(s.studentId) ?? 15;
    const mastery = masteryMap.get(s.studentId);
    const attData = attMap.get(s.studentId);

    const transitionRate = mastery && mastery.total > 0
      ? mastery.first / mastery.total
      : null;
    const attendancePct = attData && attData.total > 0
      ? attData.present / attData.total
      : null;
    const masteryPct = mastery && mastery.total > 0
      ? mastery.first / mastery.total
      : null;

    return {
      studentId: s.studentId,
      userId: s.userId,
      name: s.name,
      circleId: s.circleId,
      circleName: s.circleName,
      teacherName: s.teacherName,
      currentSurahNum: frontier?.surah ?? null,
      currentAyahNum: frontier?.ayah ?? null,
      currentSurahName: frontier ? (surahName(frontier.surah) || null) : null,
      maraqiStage: stageMap.get(s.studentId) ?? null,
      monthlyMasteredSessions: monthlyCount,
      monthlyLines: Math.round(monthlyCount * linesPerDay),
      transitionRate,
      circleAvgTransitionRate: null, // يُحسب لاحقاً بعد جمع كل الطلاب
      attendancePct,
      masteryFirstAttemptPct: masteryPct,
      khatm: khatms.get(s.studentId)!,
    };
  });

  // حساب متوسّط الحلقة
  const circleRates = new Map<string, number[]>();
  for (const r of rows) {
    if (r.transitionRate === null) continue;
    if (!circleRates.has(r.circleId)) circleRates.set(r.circleId, []);
    circleRates.get(r.circleId)!.push(r.transitionRate);
  }
  const circleAvg = new Map<string, number>();
  for (const [cId, rates] of circleRates) {
    circleAvg.set(cId, rates.reduce((a, b) => a + b, 0) / rates.length);
  }
  for (const r of rows) {
    r.circleAvgTransitionRate = circleAvg.get(r.circleId) ?? null;
  }

  return rows;
}

// ─── القسم ٤: مقارنة الحلقات ─────────────────────────────────────────────────

function buildCircleComparison(
  circles: CircleInfo[],
  students: StudentRow[],
): CircleCompRow[] {
  return circles.map((c) => {
    const ss = students.filter((s) => s.circleId === c.id);
    const attValues = ss.map((s) => s.attendancePct).filter((v): v is number => v !== null);
    const transValues = ss.map((s) => s.transitionRate).filter((v): v is number => v !== null);
    const masteryValues = ss.map((s) => s.masteryFirstAttemptPct).filter((v): v is number => v !== null);
    const avg = (arr: number[]) => arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    const struggling = ss.filter((s) => s.attendancePct !== null && s.attendancePct < 0.6).length;
    return {
      circleId: c.id,
      circleName: c.nameAr,
      teacherName: c.teacherName,
      teacherUserId: c.teacherUserId,
      studentCount: ss.length,
      attendancePct: avg(attValues),
      monthlyMasteredSessions: ss.reduce((a, s) => a + s.monthlyMasteredSessions, 0),
      avgTransitionRate: avg(transValues),
      masteryPct: avg(masteryValues),
      struggling,
    };
  });
}

// ─── الرسوم البيانيّة ─────────────────────────────────────────────────────────

async function buildCharts(
  circleIds: string[] | null,
  today: Date,
  db: PrismaClient,
): Promise<ChartPoint[]> {
  // ابدأ من أوّل سجلّ حضور أو جلسة
  const [firstAtt, firstSess] = await Promise.all([
    db.attendance.findFirst({
      where: { ...(circleIds ? { circleId: { in: circleIds } } : {}), student: studentIn("circles") },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
    db.dailySession.findFirst({
      where: { ...(circleIds ? { circleId: { in: circleIds } } : {}), student: studentIn("circles"), hifzMastered: true },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
  ]);

  const firstDate = [firstAtt?.date, firstSess?.date]
    .filter(Boolean)
    .sort((a, b) => a!.getTime() - b!.getTime())[0];

  if (!firstDate) return [];

  const todayMs = makkahDayStart(today).getTime();
  const startMs = Math.max(firstDate.getTime(), todayMs - 56 * 86_400_000); // آخر ٨ أسابيع فقط
  const circleFilter = { ...(circleIds ? { circleId: { in: circleIds } } : {}), student: studentIn("circles") };
  const date = (await classCalendar(db, today)).dates({ gte: new Date(startMs) });

  const [attAll, sessAll] = await Promise.all([
    db.attendance.findMany({
      where: { ...circleFilter, date },
      select: { date: true, status: true },
    }),
    db.dailySession.findMany({
      where: { ...circleFilter, date, hifzMastered: true },
      select: { date: true },
    }),
  ]);

  // تجميع أسبوعيّ
  const weekMap = new Map<number, { present: number; total: number; mastered: number; label: string }>();
  const getWeekKey = (d: Date) => {
    const dow = d.getUTCDay();
    const offset = (dow >= 0 && dow <= 4) ? dow : (dow === 5 ? 5 : 6);
    const weekStart = new Date(d.getTime() - offset * 86_400_000);
    return weekStart.getTime();
  };

  for (const a of attAll) {
    const k = getWeekKey(a.date);
    if (!weekMap.has(k)) weekMap.set(k, { present: 0, total: 0, mastered: 0, label: makkahDayDate(new Date(k)).slice(5) });
    const w = weekMap.get(k)!;
    w.total++;
    if (PRESENT_STATUSES.includes(a.status as AttendanceStatus)) w.present++;
  }
  for (const s of sessAll) {
    const k = getWeekKey(s.date);
    if (!weekMap.has(k)) weekMap.set(k, { present: 0, total: 0, mastered: 0, label: makkahDayDate(new Date(k)).slice(5) });
    weekMap.get(k)!.mastered++;
  }

  return Array.from(weekMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([ms, v]) => ({
      dateIso: makkahDayDate(new Date(ms)),
      hijriLabel: v.label,
      present: v.present,
      total: v.total,
      mastered: v.mastered,
    }));
}

// ─── الدالّة الرئيسيّة ────────────────────────────────────────────────────────

export async function getDashboardData(
  actorRoles: Role[],
  actorId: string,
  now: Date = new Date(),
  db: PrismaClient = defaultPrisma,
): Promise<DashboardData> {
  const { isTeacher, isDonor } = roleFlags(actorRoles);
  const today = makkahDayStart(now);
  const todayIso = makkahDayDate(now);

  if (isDonor) {
    const circles = await getActiveCircles(null, db);
    const circleIds = circles.map((c) => c.id);
    const charts = await buildCharts(circleIds, today, db);
    return {
      followUp: [],
      todayCircles: [],
      students: [],
      circleComparison: [],
      charts,
      donorMode: true,
      todayIso,
    };
  }

  const circleIds = isTeacher
    ? await getTeacherCircleIds(actorId, db)
    : (await db.circle.findMany({ where: CIRCLES_MODE, select: { id: true } })).map((c) => c.id);

  const [circles, students] = await Promise.all([
    getActiveCircles(circleIds, db),
    getActiveStudentsInCircles(circleIds, db),
  ]);

  const [followUp, todayCircles, studentRows, charts] = await Promise.all([
    Promise.all([buildFollowUp(students, today, db), classCalendar(db, now)]).then(([rows, calendar]) => openFollowUps(rows, todayIso, calendar, db)),
    buildTodayCircles(circles, today, db),
    buildStudentsTable(students, today, db),
    buildCharts(circleIds, today, db),
  ]);

  const circleComparison = buildCircleComparison(circles, studentRows);

  return {
    followUp,
    todayCircles,
    students: studentRows,
    circleComparison,
    charts,
    donorMode: false,
    todayIso,
  };
}
