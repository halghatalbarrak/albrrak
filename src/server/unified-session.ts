import { AttendanceStatus, AutoEventType, ProgramKey, type PrismaClient, type QaidahEvalResult, type RecitationGrade } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import { defaultStatusFor, toDateOnly } from "./attendance";
import { getAttendanceDayLock, type DayLock } from "./attendance-lock";
import { assertCanRecordListening, assertTeachesStudent, getCircleSessionBoard } from "./daily-session";
import { grantAuto } from "./economy";
import { getQaidahPosition, qaidahBoardRow, type QaidahBoardStudent } from "./qaidah-session";
import { getStudentSetupStatusBatch, type StudentSetupStatus } from "./student-setup";
import { nextUnitForStudent } from "./track-units";
import { todayTarget, type AyahBound, type TodayTarget } from "./today-target";
import { getUploadTable } from "./upload-log";
import { assertClassDay, classCalendar, type NoClass } from "./class-days";
import { approvedLeaves } from "./leave";
import { assertHifzOpen } from "./hasad-hold";

// ═══════════════ الشاشة الموحّدة (م ج) — لوحةٌ واحدة + الزيادة ═══════════════
//
// getUnifiedBoard يُرجع بيانات القائمة فقط (لا today/qaidah) — سريعٌ ثابتُ الاستعلامات.
// getStudentPanelDetail يُحضِر today + qaidah + الإثراء لطالبٍ واحد عند فتح بطاقته.

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

const EXTRA_EVENT: Record<"hifz" | "tarseekh" | "murajaah", AutoEventType> = {
  hifz: AutoEventType.HIFZ_EXTRA,
  tarseekh: AutoEventType.TARSEEKH_EXTRA,
  murajaah: AutoEventType.MURAJAAH_EXTRA,
};

export interface UnifiedStudent {
  studentId: string;
  name: string;
  program: string | null;
  stageLabel: string | null;
  hizb: number | null;
  yesterday: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number; mastered: boolean } | null;
  required: { tarseekhCount: number; khums: number } | null;
  weeklyPercent: number | null;
  weeklyComplete: boolean;
  todayHifzDone: boolean;
  tarseekhDone: boolean | null;
  deferredToday: boolean;
  mustRepeat: boolean;
  attendanceStatus: AttendanceStatus | null;
  setupStatus: StudentSetupStatus;
  noTrack: boolean;
  trackName: string | null;
  points: number;
  /** نقاط هذا اليوم وحده (تلقائيّةً ويدويّةً، بعد طرح ما عُكس). */
  todayPoints: number;
  hifzMastered: boolean | null;
  murajaahDone: boolean | null;
  lateMinutes: number | null;
  tarseekhGrade: RecitationGrade | null;
  murajaahGrade: RecitationGrade | null;
  /** نتيجة درس القاعدة المدنية اليوم. */
  qaidahResult: QaidahEvalResult | null;
}

/** أحداث النقاط التي تعرض الشاشة الموحّدة قيمتها على الأزرار. */
const SHOWN_EVENTS = [
  AutoEventType.ATTENDANCE_PRESENT, AutoEventType.ATTENDANCE_LATE, AutoEventType.ATTENDANCE_ABSENT, AutoEventType.ATTENDANCE_LEFT_NO_PERMISSION,
  AutoEventType.HIFZ_DONE, AutoEventType.HIFZ_MISSED, AutoEventType.TARSEEKH_DONE, AutoEventType.TARSEEKH_MISSED,
  AutoEventType.MURAJAAH_DONE, AutoEventType.MURAJAAH_MISSED, AutoEventType.TARSEEKH_EXTRA, AutoEventType.MURAJAAH_EXTRA,
  AutoEventType.QAIDAH_LESSON_MASTERED, AutoEventType.QAIDAH_LESSON_NOT_MASTERED,
];

/** قيمة كلّ حدثٍ من بنده التلقائيّ المفعَّل؛ والحدث بلا بندٍ مفعَّل يغيب (لا نقاط له). */
export async function getAutoPointValues(db: PrismaClient = prisma): Promise<Partial<Record<AutoEventType, number>>> {
  // التصاعديّ يجعل الأحدث يغلب — كما يختار grantAuto.
  const rules = await db.autoGrantRule.findMany({
    where: { active: true, eventType: { in: SHOWN_EVENTS } }, orderBy: { createdAt: "asc" }, select: { eventType: true, pointItemId: true },
  });
  const items = await db.pointItem.findMany({ where: { id: { in: rules.map((r) => r.pointItemId) } }, select: { id: true, value: true, active: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: Partial<Record<AutoEventType, number>> = {};
  for (const r of rules) {
    const item = byId.get(r.pointItemId);
    if (item?.active) out[r.eventType] = item.value;
    else delete out[r.eventType];
  }
  return out;
}

/** مجموع نقاط اليوم لكلّ طالب من سجلّ المنح (مراجعه تبدأ بيومها). */
async function getDayPoints(studentIds: string[], dk: string, db: PrismaClient): Promise<Map<string, number>> {
  if (!studentIds.length) return new Map();
  const grants = await db.autoGrant.findMany({
    where: {
      studentId: { in: studentIds }, reversedAt: null,
      OR: [{ sourceRef: dk }, { sourceRef: { startsWith: `${dk}:` } }, { sourceRef: { startsWith: `manual:${dk}:` } }],
    },
    select: { studentId: true, pointTransactionId: true },
  });
  const txns = await db.pointTransaction.findMany({ where: { id: { in: grants.map((g) => g.pointTransactionId) } }, select: { id: true, amount: true } });
  const amount = new Map(txns.map((t) => [t.id, t.amount]));
  const out = new Map<string, number>();
  for (const g of grants) out.set(g.studentId, (out.get(g.studentId) ?? 0) + (amount.get(g.pointTransactionId) ?? 0));
  return out;
}

export interface UnifiedBoard {
  circle: { id: string; nameAr: string } | null;
  program: ProgramKey | null;
  students: UnifiedStudent[];
  absentDefault: boolean;
  dayLock: DayLock;
  pointValues: Partial<Record<AutoEventType, number>>;
  /** موعد رفع اليوم ووقت رفعه إن رُفع (ISO). */
  upload: { deadline: string; uploadedAt: string | null } | null;
  /** لا حلقة في هذا اليوم (نهاية الأسبوع أو إجازة). */
  noClass: NoClass | null;
}

// ─── تفاصيل بطاقة الطالب (محضَرةٌ عند الفتح فقط) ───

/** يُثري حدود الوحدات بـsessionId وأخطاء اليوم — ٢ استعلامان لطالبٍ واحد. */
async function enrichBounds(
  studentId: string,
  units: AyahBound[],
  date: Date,
  db: PrismaClient,
): Promise<AyahBound[]> {
  if (!units.length) return [];
  const sessions = await db.dailySession.findMany({
    where: { studentId, hifzMastered: true, repairedAt: null, hifzFromSurah: { not: null } },
    select: { id: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true },
    orderBy: { date: "desc" },
  });
  const sessionMap = new Map<string, string>();
  for (const s of sessions) {
    if (s.hifzFromSurah != null && s.hifzToSurah != null) {
      const k = `${s.hifzFromSurah}:${s.hifzFromAyah ?? 0}:${s.hifzToSurah}:${s.hifzToAyah ?? 0}`;
      if (!sessionMap.has(k)) sessionMap.set(k, s.id);
    }
  }
  const knownIds = [...new Set(units.map((u) => sessionMap.get(`${u.fromSurah}:${u.fromAyah}:${u.toSurah}:${u.toAyah}`) ?? null).filter((id): id is string => id !== null))];
  const errorCounts = new Map<string, number>();
  if (knownIds.length) {
    const groups = await db.reviewError.groupBy({ by: ["sessionId"], where: { sessionId: { in: knownIds }, date }, _count: { sessionId: true } });
    for (const g of groups) errorCounts.set(g.sessionId, g._count.sessionId);
  }
  return units.map((u) => {
    const sid = sessionMap.get(`${u.fromSurah}:${u.fromAyah}:${u.toSurah}:${u.toAyah}`) ?? null;
    return { ...u, sessionId: sid, savedErrors: sid ? (errorCounts.get(sid) ?? 0) : 0 };
  });
}

export interface StudentPanelDetail {
  today: TodayTarget;
  qaidah: QaidahBoardStudent | null;
}

/** تفاصيل بطاقة طالبٍ واحد — تُحضَر عند فتح البطاقة فقط. */
export async function getStudentPanelDetail(
  actorId: string,
  studentId: string,
  program: string | null,
  date: string | Date,
  db: PrismaClient = prisma,
): Promise<StudentPanelDetail> {
  await assertTeachesStudent(actorId, studentId, db, date);
  const reviewDate = toDateOnly(date);
  const [rawToday, qaidahPos] = await Promise.all([
    todayTarget(studentId, date, db),
    program === ProgramKey.QAIDAH_MADANIYYAH ? getQaidahPosition(studentId, db, date) : Promise.resolve(null),
  ]);

  const [enrichedTarseekh, enrichedMurajaah] = await Promise.all([
    enrichBounds(studentId, rawToday.tarseekh, reviewDate, db),
    rawToday.murajaah
      ? enrichBounds(studentId, rawToday.murajaah.todaySlice, reviewDate, db).then((s) => ({ ...rawToday.murajaah!, todaySlice: s }))
      : Promise.resolve(null),
  ]);

  return {
    today: { ...rawToday, tarseekh: enrichedTarseekh, murajaah: enrichedMurajaah },
    qaidah: program === ProgramKey.QAIDAH_MADANIYYAH && qaidahPos ? qaidahBoardRow(studentId, "", qaidahPos) : null,
  };
}

// ─── لوحة القائمة (سريعة، لا today/qaidah) ───

/**
 * لوحة الحلقة الموحّدة — بيانات القائمة فقط (بلا today/qaidah).
 * يعتمد على batch ثابت الاستعلامات بدلاً من حلقة N+1.
 */
export async function getUnifiedBoard(
  actorId: string,
  circleId: string,
  date: string | Date,
  db: PrismaClient = prisma,
): Promise<UnifiedBoard> {
  const board = await getCircleSessionBoard(actorId, circleId, date, db);
  const reviewDate = toDateOnly(date);
  const studentIds = board.students.map((s) => s.studentId);

  const day = dayKey(reviewDate);
  const [attRows, setupMap, dayLock, trackRows, pointRows, pointValues, dayPoints, sessions, evals, circleRow] = await Promise.all([
    db.attendance.findMany({ where: { circleId, date: reviewDate }, select: { studentId: true, status: true, lateMinutes: true } }),
    getStudentSetupStatusBatch(studentIds, db),
    getAttendanceDayLock(circleId, date, db),
    studentIds.length
      ? db.trackAssignment.findMany({ where: { studentId: { in: studentIds }, endedAt: null }, select: { studentId: true, track: { select: { nameAr: true } } } })
      : Promise.resolve([]),
    studentIds.length
      ? db.pointTransaction.groupBy({
          by: ["studentId"],
          where: { studentId: { in: studentIds } },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
    getAutoPointValues(db),
    getDayPoints(studentIds, day, db),
    db.dailySession.findMany({ where: { studentId: { in: studentIds }, date: reviewDate }, select: { studentId: true, hifzMastered: true, murajaahDone: true, tarseekhGrade: true, murajaahGrade: true } }),
    db.qaidahDailyEval.findMany({ where: { studentId: { in: studentIds }, date: reviewDate }, select: { studentId: true, result: true } }),
    db.circle.findUnique({ where: { id: circleId }, select: { id: true, nameAr: true, timeSlot: true } }),
  ]);
  const noClass = (await classCalendar(db)).noClass(day);
  const leaveFor = await approvedLeaves(studentIds, db);
  const [uploadRow] = circleRow && !noClass ? await getUploadTable([{ ...circleRow, teacherName: "" }], [day], new Date(), db) : [];
  const sessionBy = new Map(sessions.map((s) => [s.studentId, s]));
  const evalBy = new Map(evals.map((e) => [e.studentId, e.result]));
  const statusBy = new Map(attRows.map((r) => [r.studentId, r]));
  const withTrack = new Map(trackRows.map((r) => [r.studentId, r.track.nameAr]));
  const balanceMap = new Map(pointRows.map((r) => [r.studentId, r._sum.amount ?? 0]));

  const students: UnifiedStudent[] = board.students.map((s) => ({
    studentId: s.studentId,
    name: s.name,
    program: s.program,
    stageLabel: s.stageLabel,
    hizb: s.hizb,
    yesterday: s.yesterday,
    required: s.required,
    weeklyPercent: s.weeklyPercent,
    weeklyComplete: s.weeklyComplete,
    todayHifzDone: s.todayHifzDone,
    tarseekhDone: s.tarseekhDone,
    deferredToday: s.deferredToday,
    mustRepeat: s.mustRepeat,
    attendanceStatus: statusBy.get(s.studentId)?.status ?? (leaveFor(s.studentId, day) ? AttendanceStatus.PRE_EXCUSED : null),
    setupStatus: setupMap.get(s.studentId) ?? { studentId: s.studentId, isComplete: true, blockers: [], warnings: [] },
    noTrack: s.program === "MARAQI" && !withTrack.has(s.studentId),
    trackName: withTrack.get(s.studentId) ?? null,
    points: balanceMap.get(s.studentId) ?? 0,
    todayPoints: dayPoints.get(s.studentId) ?? 0,
    hifzMastered: sessionBy.get(s.studentId)?.hifzMastered ?? null,
    murajaahDone: sessionBy.get(s.studentId)?.murajaahDone ?? null,
    lateMinutes: statusBy.get(s.studentId)?.lateMinutes ?? null,
    tarseekhGrade: sessionBy.get(s.studentId)?.tarseekhGrade ?? null,
    murajaahGrade: sessionBy.get(s.studentId)?.murajaahGrade ?? null,
    qaidahResult: evalBy.get(s.studentId) ?? null,
  }));

  return {
    circle: board.circle,
    program: null,
    students,
    absentDefault: defaultStatusFor(date) === AttendanceStatus.ABSENT_UNEXCUSED,
    dayLock,
    pointValues,
    noClass,
    upload: uploadRow ? { deadline: uploadRow.todayDeadline, uploadedAt: uploadRow.cells[0].uploadedAt } : null,
  };
}

export interface ExtraArgs {
  studentId: string; actorId: string; kind: "hifz" | "tarseekh" | "murajaah"; date: string | Date;
}
export interface ExtraResult {
  unit: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number } | null;
}

export async function recordExtra(args: ExtraArgs, db: PrismaClient = prisma): Promise<ExtraResult> {
  await assertCanRecordListening(args.actorId, args.studentId, db, args.date);
  await assertClassDay(args.date, db);
  if (args.kind === "hifz") await assertHifzOpen(args.studentId, db); // الحكم ١٠: موقوفٌ حتى ينجح في الحصاد
  const next = await nextUnitForStudent(args.studentId, db);
  if (!next) return { unit: null };
  const dk = dayKey(toDateOnly(args.date));
  const sourceRef = `${dk}:${next.startSurah}:${next.startAyah}`;
  await grantAuto(db, EXTRA_EVENT[args.kind], args.studentId, sourceRef);
  return { unit: { fromSurah: next.startSurah, fromAyah: next.startAyah, toSurah: next.endSurah, toAyah: next.endAyah } };
}
