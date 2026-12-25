import type { AdminMode } from "@/lib/admin-mode";
import { circleIn, enrolledIn } from "./admin-modes";
import {
  ApprovalKind,
  ApprovalStatus,
  AttendanceStatus,
  AutoEventType,
  ProgramKey,
  ProgressState,
  Role,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate, makkahDayStart } from "@/lib/makkah-day";

import { assertCapability } from "./authz";
import { assertAttendanceDayOpen } from "./attendance-lock";
import { decide } from "./approval";
import { canSubstitute, listSubstituteCircles, type SubstitutePeriod } from "./circle-substitute";
import { grantAuto, reverseConflictingAutoGrants, ATTENDANCE_EVENT_GROUP } from "./economy";
import { emitEvent } from "./events";
import { notifyAbsence } from "./guardian-messages";
import { stampUploadedAt } from "./upload-log";
import { verr, aerr } from "./errors";
import { assertClassDay } from "./class-days";
import { leaveCovers } from "@/lib/leave";
import { approvedLeaves, assertStudentOrGuardian, leaveOf } from "./leave";

// ═══════════════ الحضور والقياس (م٢ — DESIGN §١٠ و§١١) ═══════════════
//
// الرصد (§١٠٫١): الشاشة تفترض الجميع حاضرين، والمعلم يؤشّر الغائب فقط — فنستقبل
// «الاستثناءات» لا القائمة كاملة، ونشتقّ البقية حضورًا. ويعمل بلا إنترنت ويُزامن:
// السجل مُعرَّفٌ بمفتاح (الطالب، اليوم) فإعادة الإرسال idempotent (لا تكرار، لا عدٌّ مضاعف).
//
// القياس (§١١٫٤): «أيام الحضور» لا أيام التقويم. الحالات التي تُحتسب يوم حضور:
// حاضر + متأخر + خرج مبكرًا (أيّ حضورٍ فعليّ نال نصيبًا من الجلسة). الغياب بنوعيه
// والاستئذان لا يُحتسبان. العدّاد يقع على المرحلة الجارية (StageProgress.attendanceDays).
//
// العذر والاستئذان (§١٠٫٢): إجراءان بدورة حياة عبر محرّك الاعتمادات (ABSENCE_EXCUSE)،
// لا حالتان يؤشّرهما المعلم. القبول حسب التفويض (§٣٫٣)، وكلّ قبولٍ يُسجَّل بصاحبه
// (قاعدة مطلقة §١٠٫٢: من يملك تحويل «غائب» إلى «معذور» يملك تجميل أرقام القياس).

/** الحالات التي تُحتسب «يوم حضور» في القياس (§١١٫٤ — قرار: أيّ حضورٍ فعليّ). */
export const COUNTED_STATUSES: ReadonlySet<AttendanceStatus> = new Set([
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.LEFT_EARLY,
]);

/** لا عتبات مخترعة (§١١٫١): التنبيه على الشريحة العليا معطَّل حتى ٢٠ إتمامًا للباب. */
export const PEER_ALERT_MIN_COMPLETIONS = 20;

const isCounted = (s: AttendanceStatus) => COUNTED_STATUSES.has(s);

/**
 * حدث النقاط التلقائيّ المطابق لحالة الحضور (م ب). «مستأذن» (بعذرٍ/مسبقًا) و«خرج مبكّرًا»
 * المتقاعَدة ⟵ null (لا حدث، صفر). الإدارة تربط بنداً بكلّ حدثٍ بالقيمة التي تختارها.
 */
function attendanceEvent(s: AttendanceStatus): AutoEventType | null {
  switch (s) {
    case AttendanceStatus.PRESENT: return AutoEventType.ATTENDANCE_PRESENT;
    case AttendanceStatus.LATE: return AutoEventType.ATTENDANCE_LATE;
    case AttendanceStatus.ABSENT_UNEXCUSED: return AutoEventType.ATTENDANCE_ABSENT;
    case AttendanceStatus.LEFT_NO_PERMISSION: return AutoEventType.ATTENDANCE_LEFT_NO_PERMISSION;
    default: return null; // ABSENT_EXCUSED · PRE_EXCUSED · LEFT_EARLY (متقاعَدة)
  }
}

/** مفتاح يوم الحضور (منتصف ليل UTC لليوم المكّيّ) — يطابق @db.Date ويوم بقيّة المنصّة (يوم مكّة). */
export function toDateOnly(input: string | Date): Date {
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) throw verr("invalidDate");
  return makkahDayStart(d);
}

/** أحداث سجلّ حضور طالبٍ في يوم: تصحيحُ يومٍ مضى، وتأكيدُ غيابه (بلا كتابةٍ في السجلّ). */
export const EV_ATTENDANCE_CORRECTED = "ATTENDANCE_CORRECTED";
export const EV_ABSENCE_CONFIRMED = "ABSENCE_CONFIRMED";
export const attendanceRecordId = (studentId: string, day: string) => `${studentId}:${day}`;

/** يمثّل مفتاح اليوم نصًّا YYYY-MM-DD بتوقيت مكّة (لمقارنة حمولات الاعتماد ومرجع المنح). */
function dateKey(d: Date): string {
  return makkahDayDate(d);
}

// ═══════════════ قلب الأصل إلى «غياب» (م ج) — بلا أثر رجعيّ ═══════════════
//
// القرار (م ج): من لم يُرصد يومًا = غائب، لا حاضر. لكن **القلب يسري من تاريخ النشر
// فصاعدًا فقط**؛ الأيّام السابقة له تبقى على الأصل القديم (حاضر). الآليّة: عتبةٌ
// تاريخيّة صريحة (ABSENT_DEFAULT_FROM) — كلّ اشتقاقٍ لحالة طالبٍ لم يُرصد يمرّ بها،
// فيُشتقّ الماضي حاضرًا والحاضر/المستقبل غيابًا. لا كتابة، لا تعديل لسجلٍّ ماضٍ:
// السجلّات المخزّنة أصلًا (بمفتاح الطالب+اليوم) لا تُمَسّ — الاشتقاق للفراغ فقط.
//
// لماذا آمن؟ (١) الأيّام المرصودة سابقًا لها سجلّاتٌ ثابتة تُقرأ كما هي (لا اشتقاق).
// (٢) الفراغ في يومٍ ماضٍ (< العتبة) ما زال يُشتقّ حاضرًا — فلا حلقةٌ قائمةٌ تنقلب.
// (٣) الشاشة الموحّدة (م ج) هي أداة رفع الحاضرين؛ فالقلب آمنٌ معها.

/** عتبة قلب الأصل إلى «غياب» — تاريخ النشر. فيها وبعدها: الأصل غياب. قبلها: حاضر. */
export const ABSENT_DEFAULT_FROM = toDateOnly("2026-09-23");

/**
 * الحالة الافتراضيّة لطالبٍ **لم يُرصد** في يومٍ ما — بحسب عتبة القلب (§ م ج).
 * تاريخٌ في العتبة أو بعدها ← غائب (ABSENT_UNEXCUSED)؛ قبلها ← حاضر (لا أثر رجعيّ).
 */
export function defaultStatusFor(date: string | Date): AttendanceStatus {
  return toDateOnly(date).getTime() >= ABSENT_DEFAULT_FROM.getTime()
    ? AttendanceStatus.ABSENT_UNEXCUSED
    : AttendanceStatus.PRESENT;
}

// ═══════════════ حدود الرصد في الخادم ═══════════════

/**
 * المعلم يرصد حلقاته فقط (§٣٫٢). المدير/المشرف يرصد أي حلقة (أصل الصلاحية).
 * معلمٌ لحلقةٍ ليست له ← يُرفض في الخادم (لا في الواجهة).
 */
export async function assertCanRecordCircle(
  actorId: string,
  circleId: string,
  db: PrismaClient = prisma,
  /** اليوم المرصود: يُجيز البديلَ الموكَّل على هذه الحلقة في هذا اليوم. وبدونه لا يُجاز. */
  date?: string | Date,
  now?: Date,
): Promise<void> {
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { roles: true },
  });
  if (!actor) throw aerr("attendanceUserNotFound");
  if (actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) {
    return;
  }
  const link = await db.circleTeacher.findFirst({
    where: { circleId, teacherId: actorId, endedAt: null },
    select: { circleId: true },
  });
  if (!link && !(date && (await canSubstitute(actorId, circleId, date, db, now)))) {
    throw aerr("onlyYourCircles");
  }
}


// ═══════════════ عدّاد أيام الحضور — بالانتقال (idempotent) ═══════════════

/**
 * يطبّق فرق يومٍ واحد (±١) على المراحل الجارية للطالب. الفرق يُحسب بانتقال الحالة
 * (حُوسِبت ← لم تُحسب)، فإعادة الرصد بالحالة نفسها = صفر (لا عدٌّ مضاعف عند المزامنة).
 */
async function applyAttendanceDayDelta(
  db: Prisma.TransactionClient,
  studentId: string,
  delta: number,
): Promise<void> {
  if (delta === 0) return;
  const rows = await db.stageProgress.findMany({
    where: { studentId, state: ProgressState.IN_PROGRESS },
    select: { id: true, attendanceDays: true },
  });
  for (const r of rows) {
    await db.stageProgress.update({
      where: { id: r.id },
      data: { attendanceDays: Math.max(0, r.attendanceDays + delta) },
    });
  }
}

/**
 * يُثبت حالة حضورٍ ليوم (upsert بمفتاح الطالب+اليوم) ويحرّك العدّاد بالانتقال.
 * يُستدعى داخل معاملة. يعيد الحالة السابقة (أو null إن أُنشئ السجل الآن).
 */
async function upsertAttendance(
  tx: Prisma.TransactionClient,
  args: {
    studentId: string;
    circleId: string;
    date: Date;
    status: AttendanceStatus;
    recordedBy: string;
    note?: string | null;
    lateMinutes?: number | null;
    excuseAcceptedBy?: string | null;
    excuseAcceptedAt?: Date | null;
  },
): Promise<AttendanceStatus | null> {
  const existing = await tx.attendance.findUnique({
    where: { studentId_date: { studentId: args.studentId, date: args.date } },
    select: { status: true },
  });

  const base = {
    status: args.status,
    circleId: args.circleId,
    recordedBy: args.recordedBy,
    ...(args.note !== undefined ? { note: args.note } : {}),
    // الدقائق مع «متأخّر» وحدها: تغيير الحالة يمسحها، وإعادة «متأخّر» بلا دقائق لا تمسّها.
    ...(args.status !== AttendanceStatus.LATE ? { lateMinutes: null } : args.lateMinutes !== undefined ? { lateMinutes: args.lateMinutes } : {}),
    ...(args.excuseAcceptedBy !== undefined ? { excuseAcceptedBy: args.excuseAcceptedBy } : {}),
    ...(args.excuseAcceptedAt !== undefined ? { excuseAcceptedAt: args.excuseAcceptedAt } : {}),
  };

  await tx.attendance.upsert({
    where: { studentId_date: { studentId: args.studentId, date: args.date } },
    update: base,
    create: { studentId: args.studentId, date: args.date, ...base },
  });
  if (!existing) await stampUploadedAt(tx, args.studentId, args.date);

  const prevCounted = existing ? isCounted(existing.status) : false;
  const nextCounted = isCounted(args.status);
  await applyAttendanceDayDelta(
    tx,
    args.studentId,
    Number(nextCounted) - Number(prevCounted),
  );
  return existing?.status ?? null;
}

// ═══════════════ رصد الجلسة — الاستثناء لا القاعدة ═══════════════

export interface AttendanceMark {
  studentId: string;
  status: AttendanceStatus;
  note?: string;
}

export interface RecordSessionArgs {
  circleId: string;
  date: string | Date;
  /** الاستثناءات فقط (الغائب/المتأخر…). البقية تُشتقّ حضورًا. */
  exceptions: AttendanceMark[];
  recorderId: string;
  /** اللحظة المرجعيّة لحساب قفل اليوم (اختبارات) — افتراضها الآن. */
  now?: Date;
  /** جانب القائمة المرصودة. من في الجانب الآخر لا يُكتب له شيءٌ ما لم يُذكر باسمه: لم يظهر للراصد. */
  mode?: AdminMode;
}

export interface RecordSessionResult {
  total: number;
  present: number;
  absent: number;
}

/** ما يصير «مستأذن» في يوم استئذانٍ معتمَد. */
/** من يُحضَّر في هذا الجانب: المعلّق مؤقّتاً من مُدَّكِر لا يُحضَّر. */
const recordedIn = (mode: AdminMode) => ({ ...enrolledIn(mode), ...(mode === "muddakir" ? { suspendedAt: null } : {}) });

const IS_AWAY: ReadonlySet<AttendanceStatus> = new Set([AttendanceStatus.ABSENT_UNEXCUSED, AttendanceStatus.PRE_EXCUSED]);

/**
 * يرصد جلسة حلقةٍ ليوم. المعلم يرسل الاستثناءات، والخادم يشتقّ البقية حضورًا،
 * ويطبّق «مستأذن مسبقًا» المعتمَد تلقائيًّا (تحويلٌ كسول عند حلول اليوم — لا مجدول).
 * idempotent: مفتاح (الطالب، اليوم) + عدٌّ بالانتقال ⟵ إعادة الإرسال بلا أثرٍ مضاعف.
 */
export async function recordSession(
  args: RecordSessionArgs,
  db: PrismaClient = prisma,
): Promise<RecordSessionResult> {
  const date = toDateOnly(args.date);
  await assertCanRecordCircle(args.recorderId, args.circleId, db, args.date, args.now);
  await assertClassDay(args.date, db);
  // §٣ (قفل الحضور): الرصد اللحظيّ يُرفض في يومٍ مقفل — في الخادم لا الواجهة.
  await assertAttendanceDayOpen(args.circleId, args.date, db, args.now);

  // قائمة الحلقة = المنتسبون نشطًا في هذا الجانب، ومن ذُكر من أهلها (رصدٌ محفوظٌ في الجهاز قبل الفصل).
  const enrollments = await db.enrollment.findMany({
    where: { circleId: args.circleId, OR: [recordedIn(args.mode ?? "circles"), { endedAt: null, studentId: { in: args.exceptions.map((m) => m.studentId) } }] },
    select: { studentId: true },
  });
  const roster = new Set(enrollments.map((e) => e.studentId));
  if (roster.size === 0) {
    throw verr("noStudentsInCircle");
  }

  // كل استثناءٍ لطالبٍ من الحلقة (رصد غريبٍ ← يُرفض).
  const marks = new Map<string, AttendanceMark>();
  for (const m of args.exceptions) {
    if (!roster.has(m.studentId)) {
      throw verr("markStudentNotInCircle");
    }
    if (!Object.values(AttendanceStatus).includes(m.status)) {
      throw verr("unknownAttendanceStatus");
    }
    marks.set(m.studentId, m);
  }

  // الاستئذان المعتمَد لهذا اليوم: من لم يُرصد حاضراً يُحفظ «مستأذن» بلا خصم.
  const dk = dateKey(date);
  const leaveFor = await approvedLeaves([...roster], db);
  const unexcused: string[] = [];

  let absent = 0;
  await db.$transaction(async (tx) => {
    for (const studentId of roster) {
      const mark = marks.get(studentId);
      const pre = leaveFor(studentId, dk);

      let status: AttendanceStatus;
      let note: string | null | undefined;
      let excuseBy: string | null | undefined;
      let excuseAt: Date | null | undefined;

      if (mark && !(pre && IS_AWAY.has(mark.status))) {
        status = mark.status;
        note = mark.note ?? null;
      } else if (pre) {
        status = AttendanceStatus.PRE_EXCUSED;
        note = pre.reason;
        excuseBy = pre.by;
        excuseAt = pre.at;
      } else {
        // الأصل بحسب عتبة القلب (م ج): ماضٍ ← حاضر، اليوم/مستقبل ← غياب. لا أثر رجعيّ.
        status = defaultStatusFor(date);
        note = null;
      }

      if (!isCounted(status)) absent += 1;
      if (mark && status === AttendanceStatus.ABSENT_UNEXCUSED) unexcused.push(studentId);

      await upsertAttendance(tx, {
        studentId,
        circleId: args.circleId,
        date,
        status,
        recordedBy: args.recorderId,
        note,
        ...(excuseBy !== undefined ? { excuseAcceptedBy: excuseBy } : {}),
        ...(excuseAt !== undefined ? { excuseAcceptedAt: excuseAt } : {}),
      });

      // منح/خصم تلقائيّ بحسب حالة الحضور (م ب): حدثٌ مفصّلٌ لكلّ حالة. عكسُ منح اليوم المتنافي
      // أوّلاً (م ج، ق٥): تغيير الحالة في اليوم نفسه يعكس السابقة بقيدٍ تعويضيّ (بلا تراكم)،
      // ثمّ يُمنح الجديد. «مستأذن» (evt=null) ⟵ لا منحَ جديد، لكن يُعكَس السابق (تحوّلٌ لغير مانح).
      const evt = attendanceEvent(status);
      await reverseConflictingAutoGrants(tx, { studentId, dayKey: dk, group: ATTENDANCE_EVENT_GROUP, keepEvent: evt ?? undefined, actorId: args.recorderId });
      if (evt) await grantAuto(tx, evt, studentId, dk);
    }

    await emitEvent(tx, {
      type: "ATTENDANCE_RECORDED",
      subjectType: "Circle",
      subjectId: args.circleId,
      actorId: args.recorderId,
      payload: { date: dk, total: roster.size, absent },
    });
  });

  // تنبيه وليّ الأمر بالغياب غير المبرَّر فقط (الفكرة ٩) — بعد الرصد، بلا تعطيلٍ إن فشل.
  for (const studentId of unexcused) {
    try { await notifyAbsence(studentId, dk, db); } catch { /* التنبيه إضافةٌ لا تُعطّل الرصد */ }
  }

  return { total: roster.size, present: roster.size - absent, absent };
}

/** خيارات دقائق التأخّر على الشاشة. */
export const LATE_MINUTES: readonly number[] = [5, 10, 15, 30];

export interface MarkAttendanceArgs {
  circleId: string;
  studentId: string;
  status: AttendanceStatus;
  /** مع «متأخّر» وحدها؛ null تمسحها، وغيابها لا يمسّ المحفوظ. */
  lateMinutes?: number | null;
  date: string | Date;
  recorderId: string;
  /** اللحظة المرجعيّة لحساب قفل اليوم (اختبارات) — افتراضها الآن. */
  now?: Date;
}

/**
 * تأشير حضور **طالبٍ واحد** (للشاشة الموحّدة — م ج): يرفع حالته وحده بلا اشتقاق البقيّة،
 * ويُطلق حدثها التلقائيّ (حاضر/متأخّر/غائب/خرج بلا إذن؛ مستأذن ⟵ لا حدث). المرجع = مفتاح
 * اليوم (منع ازدواج)، والعدّاد يتحرّك بالانتقال (كنمط recordSession). idempotent.
 */
export async function markStudentAttendance(
  args: MarkAttendanceArgs,
  db: PrismaClient = prisma,
): Promise<{ status: AttendanceStatus }> {
  await assertCanRecordCircle(args.recorderId, args.circleId, db, args.date, args.now);
  await assertClassDay(args.date, db);
  if (!Object.values(AttendanceStatus).includes(args.status)) throw verr("unknownAttendanceStatus");
  if (args.lateMinutes != null && (args.status !== AttendanceStatus.LATE || !LATE_MINUTES.includes(args.lateMinutes))) throw verr("lateMinutesInvalid");
  const date = toDateOnly(args.date);
  const enr = await db.enrollment.findFirst({
    where: { studentId: args.studentId, circleId: args.circleId, endedAt: null },
    select: { id: true },
  });
  if (!enr) throw verr("studentNotInThisCircle");
  // §٣ (قفل الحضور): التأشير اللحظيّ يُرفض في يومٍ مقفل — في الخادم.
  await assertAttendanceDayOpen(args.circleId, args.date, db, args.now);
  const dk = dateKey(date);
  const leave = IS_AWAY.has(args.status) ? (await approvedLeaves([args.studentId], db))(args.studentId, dk) : null;
  const status = leave ? AttendanceStatus.PRE_EXCUSED : args.status;
  await db.$transaction(async (tx) => {
    // ضغطتان معاً: الثانية تنتظر الأولى وترى حالتها، فلا يُحسب اليوم ولا تعود النقاط مرّتين.
    await tx.$queryRaw`SELECT 1 FROM "Attendance" WHERE "studentId" = ${args.studentId} AND "date" = ${dk}::date FOR UPDATE`;
    const before = await upsertAttendance(tx, { studentId: args.studentId, circleId: args.circleId, date, status, lateMinutes: args.lateMinutes, recordedBy: args.recorderId, ...(leave ? { note: leave.reason, excuseAcceptedBy: leave.by, excuseAcceptedAt: leave.at } : {}) });
    if (before && before !== status && dk < makkahDayDate(args.now ?? new Date())) {
      await emitEvent(tx, { type: EV_ATTENDANCE_CORRECTED, subjectType: "AttendanceRecord", subjectId: attendanceRecordId(args.studentId, dk), actorId: args.recorderId, payload: { circleId: args.circleId, date: dk, from: before, to: status } });
    }
    // م ج (ق٥): اعكس منح اليوم المتنافي أوّلاً (تغيير الحالة لا يُراكم)، ثمّ امنح الجديد.
    const evt = attendanceEvent(status);
    await reverseConflictingAutoGrants(tx, { studentId: args.studentId, dayKey: dk, group: ATTENDANCE_EVENT_GROUP, keepEvent: evt ?? undefined, actorId: args.recorderId });
    if (evt) await grantAuto(tx, evt, args.studentId, dk);
  });
  return { status };
}

export interface RecordableCircle {
  id: string;
  nameAr: string;
  /** حاضرةٌ حين يرصدها الفاعل نيابةً عن معلّمها. */
  substitute?: SubstitutePeriod & { teacherName: string };
}

/** حلقات الجانب التي يحقّ للفاعل رصدها: المعلم حلقاته ثمّ ما هو موكَّلٌ عليه اليوم، والمدير/المشرف كلّها (§٣٫٢). */
export async function listRecordableCircles(
  actorId: string,
  mode: AdminMode,
  db: PrismaClient = prisma,
): Promise<RecordableCircle[]> {
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { roles: true },
  });
  if (!actor) return [];
  if (actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) {
    return db.circle.findMany({
      where: { deletedAt: null, ...circleIn(mode) },
      select: { id: true, nameAr: true },
      orderBy: { nameAr: "asc" },
    });
  }
  const links = await db.circleTeacher.findMany({
    where: { teacherId: actorId, endedAt: null, circle: circleIn(mode) },
    select: { circle: { select: { id: true, nameAr: true } } },
  });
  const own: RecordableCircle[] = links.map((l) => l.circle).sort((a, b) => a.nameAr.localeCompare(b.nameAr, "ar"));
  const covered = (await listSubstituteCircles(actorId, db)).filter((c) => !own.some((o) => o.id === c.id));
  if (!covered.length) return own;
  const here = new Set((await db.circle.findMany({ where: { id: { in: covered.map((c) => c.id) }, ...circleIn(mode) }, select: { id: true } })).map((c) => c.id));
  return [...own, ...covered.filter((c) => here.has(c.id))];
}

/** معلّمٌ في حلقته (أو ما هو موكَّلٌ عليه) حفّاظ، فله حضورهم وتقاريرهم في «المُدَّكِر». */
export const teachesMuddakir = async (user: { id: string; roles: Role[] }, db: PrismaClient = prisma): Promise<boolean> =>
  user.roles.includes(Role.TEACHER) && (await listRecordableCircles(user.id, "muddakir", db)).length > 0;

// ═══════════════ عرض قائمة الرصد (للشاشة) ═══════════════

export interface RosterRow {
  studentId: string;
  name: string;
  status: AttendanceStatus;
  note: string | null;
  /** برنامج الطالب في قيده (شارةٌ في الواجهة؛ الحلقة قد تجمع برامج مختلفة). */
  programKey: ProgramKey | null;
}

/** قائمة الحلقة ليومٍ مع الحالة المسجَّلة (أو حاضر افتراضًا) — لملء الشاشة. */
export async function getSessionRoster(
  circleId: string,
  date: string | Date,
  mode: AdminMode,
  db: PrismaClient = prisma,
): Promise<RosterRow[]> {
  const d = toDateOnly(date);
  const enrollments = await db.enrollment.findMany({
    where: { circleId, ...recordedIn(mode) },
    select: {
      program: { select: { key: true } },
      student: { select: { id: true, user: { select: { nameAsInId: true } } } },
    },
  });
  const rows = await db.attendance.findMany({
    where: { circleId, date: d },
    select: { studentId: true, status: true, note: true },
  });
  const byStudent = new Map(rows.map((r) => [r.studentId, r]));
  const leaveFor = await approvedLeaves(enrollments.map((e) => e.student.id), db);
  return enrollments
    .map((e) => {
      const rec = byStudent.get(e.student.id);
      const leave = rec ? null : leaveFor(e.student.id, dateKey(d));
      return {
        studentId: e.student.id,
        name: e.student.user.nameAsInId,
        status: rec?.status ?? (leave ? AttendanceStatus.PRE_EXCUSED : defaultStatusFor(d)), // م ج: الفراغ = غياب من العتبة فصاعدًا
        note: rec?.note ?? leave?.reason ?? null,
        programKey: e.program?.key ?? null,
      };
    })
    // فرزٌ حسب البرنامج ثمّ الاسم — فتتجمّع برامج الحلقة المختلطة.
    .sort((a, b) => (a.programKey ?? "").localeCompare(b.programKey ?? "") || a.name.localeCompare(b.name, "ar"));
}

// ═══════════════ العذر والاستئذان — إجراءان بدورة حياة ═══════════════

type ExcuseTarget = "ABSENT_EXCUSED" | "PRE_EXCUSED";

interface ExcusePayload {
  targetStatus: ExcuseTarget;
  date: string;
  reason: string;
  [k: string]: Prisma.JsonValue | undefined;
}

async function proposeAbsenceExcuse(
  target: ExcuseTarget,
  args: { studentId: string; date: string | Date; reason: string; requestedBy: string },
  db: PrismaClient,
) {
  const reason = args.reason?.trim();
  if (!reason) throw verr("excuseReasonRequired");
  const date = toDateOnly(args.date);
  await assertClassDay(date, db);

  if (target === "PRE_EXCUSED") {
    const today = toDateOnly(new Date());
    if (date.getTime() < today.getTime()) {
      throw verr("preExcuseFutureOnly");
    }
  }

  return db.$transaction(async (tx) => {
    await assertStudentOrGuardian(args.requestedBy, args.studentId, tx);

    // لا طلبٌ مكرّرٌ معلّقٌ لنفس اليوم.
    const dk = dateKey(date);
    const pending = await tx.approval.findMany({
      where: {
        kind: ApprovalKind.ABSENCE_EXCUSE,
        status: ApprovalStatus.PENDING,
        subjectId: args.studentId,
      },
      select: { payload: true },
    });
    if (pending.some((p) => (p.payload as unknown as ExcusePayload | null)?.date === dk)) {
      throw verr("dayRequestPending");
    }

    const payload: ExcusePayload = { targetStatus: target, date: dk, reason };
    const approval = await tx.approval.create({
      data: {
        kind: ApprovalKind.ABSENCE_EXCUSE,
        subjectType: "Student",
        subjectId: args.studentId,
        proposedBy: args.requestedBy,
        status: ApprovalStatus.PENDING,
        payload: payload as unknown as Prisma.InputJsonObject,
      },
    });
    await emitEvent(tx, {
      type: "ABSENCE_EXCUSE_PROPOSED",
      subjectType: "Approval",
      subjectId: approval.id,
      actorId: args.requestedBy,
      payload: { target, date: dk },
    });
    return approval;
  });
}

export interface ExcuseRequestArgs {
  studentId: string;
  date: string | Date;
  reason: string;
  requestedBy: string;
}

/** «غائب بعذر»: طلبٌ لعذرِ غيابٍ واقع (تاريخٌ مضى أو اليوم). */
export function requestAbsenceExcuse(args: ExcuseRequestArgs, db: PrismaClient = prisma) {
  return proposeAbsenceExcuse("ABSENT_EXCUSED", args, db);
}

/** «مستأذن مسبقًا»: طلبٌ قبل الموعد يتحوّل حالةً عند حلول اليوم. */
export function requestPreExcuse(args: ExcuseRequestArgs, db: PrismaClient = prisma) {
  return proposeAbsenceExcuse("PRE_EXCUSED", args, db);
}

/** أيّامٌ من الاستئذان رُصدت «غائب» قبل اعتماده: تصير «مستأذن» ويعود ما خُصم بسببها. */
async function excuseRecordedAbsences(studentId: string, leave: ReturnType<typeof leaveOf>, decidedBy: string, db: PrismaClient): Promise<void> {
  if (!leave) return;
  const rows = await db.attendance.findMany({
    where: { studentId, status: AttendanceStatus.ABSENT_UNEXCUSED, date: { gte: toDateOnly(leave.from), lte: toDateOnly(leave.to) } },
    select: { circleId: true, date: true },
  });
  for (const row of rows.filter((r) => leaveCovers(leave, dateKey(r.date)))) {
    const dk = dateKey(row.date);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Attendance" WHERE "studentId" = ${studentId} AND "date" = ${dk}::date FOR UPDATE`;
      await upsertAttendance(tx, { studentId, circleId: row.circleId, date: row.date, status: AttendanceStatus.PRE_EXCUSED, recordedBy: decidedBy, note: leave.reason, excuseAcceptedBy: decidedBy, excuseAcceptedAt: new Date() });
      await reverseConflictingAutoGrants(tx, { studentId, dayKey: dk, group: ATTENDANCE_EVENT_GROUP, actorId: decidedBy });
      await emitEvent(tx, { type: "ABSENCE_EXCUSE_APPLIED", subjectType: "Student", subjectId: studentId, actorId: decidedBy, payload: { date: dk, status: AttendanceStatus.PRE_EXCUSED } });
    });
  }
}

export interface DecideExcuseArgs {
  approvalId: string;
  decidedBy: string;
  decision: "APPROVED" | "REJECTED";
  note?: string;
}

/**
 * قبول/رفض العذر. **قاعدة مطلقة (§١٠٫٢):** لا يقبل إلا صاحب صلاحية ABSENCE_EXCUSE
 * (أصالةً أو بتفويض §٣٫٣) — وإلا AuthorizationError. وكلّ قبولٍ يُسجَّل بصاحبه
 * (excuseAcceptedBy/At) على سجل الحضور. عند الاعتماد يُطبَّق الأثر في المعاملة نفسها.
 */
export async function decideExcuse(
  args: DecideExcuseArgs,
  db: PrismaClient = prisma,
) {
  // الحارس المطلق: التفويض قبل أي أثر.
  await assertCapability(args.decidedBy, "ABSENCE_EXCUSE", db);

  const found = await db.approval.findUnique({
    where: { id: args.approvalId },
    select: { kind: true, status: true },
  });
  if (!found || found.kind !== ApprovalKind.ABSENCE_EXCUSE) {
    throw verr("excuseRequestNotFound");
  }

  const approval = await decide(
    {
      approvalId: args.approvalId,
      decidedBy: args.decidedBy,
      decision: args.decision,
      note: args.note,
    },
    db,
  );
  if (args.decision !== "APPROVED") return approval;

  const p = approval.payload as unknown as ExcusePayload | null;
  if (!p || (p.targetStatus !== "ABSENT_EXCUSED" && p.targetStatus !== "PRE_EXCUSED")) {
    throw verr("excusePayloadCorrupt");
  }
  const studentId = approval.subjectId;
  if (p.targetStatus === "PRE_EXCUSED") await excuseRecordedAbsences(studentId, leaveOf(p), args.decidedBy, db);
  if (!p.date) return approval; // مدّةٌ: تُقرأ أيّامها من الاعتماد نفسه (leave.ts)
  const date = toDateOnly(p.date);
  const newStatus =
    p.targetStatus === "ABSENT_EXCUSED"
      ? AttendanceStatus.ABSENT_EXCUSED
      : AttendanceStatus.PRE_EXCUSED;

  await db.$transaction(async (tx) => {
    // الحلقة النشطة للطالب — لسجل حضورٍ جديد إن لم يكن اليوم مرصودًا بعد.
    const enrollment = await tx.enrollment.findFirst({
      where: { studentId, endedAt: null },
      select: { circleId: true },
    });

    const existing = await tx.attendance.findUnique({
      where: { studentId_date: { studentId, date } },
      select: { circleId: true },
    });

    // «مستأذن مسبقًا» ليومٍ لم يُرصد بعد ولا حلقة نشطة: يبقى الاعتماد، ويُطبَّق لاحقًا
    // كسولًا عند الرصد (recordSession يقرأ decidedBy من الاعتماد المعتمَد).
    const circleId = existing?.circleId ?? enrollment?.circleId ?? null;
    if (!existing && !enrollment) return;
    // طالب المدّكر بلا حلقة: لا حضور حلقة.
    if (!circleId) return;

    await upsertAttendance(tx, {
      studentId,
      circleId,
      date,
      status: newStatus,
      recordedBy: args.decidedBy,
      note: p.reason,
      excuseAcceptedBy: args.decidedBy, // يُسجَّل بصاحبه — القاعدة المطلقة
      excuseAcceptedAt: new Date(),
    });
    await emitEvent(tx, {
      type: "ABSENCE_EXCUSE_APPLIED",
      subjectType: "Student",
      subjectId: studentId,
      actorId: args.decidedBy,
      payload: { date: p.date, status: newStatus },
    });
  });

  return approval;
}

// ═══════════════ القياس — بوسيط الأقران بلا حكم (§١١) ═══════════════

/** الوسيط (لا المتوسط §١١٫٣): غائبٌ طويلًا يُفسد المتوسط ولا يحرّك الوسيط. */
export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface ChapterMeasurement {
  stageId: string;
  peerMedian: number | null;
  cohortSize: number; // من بدأ الباب (له أيام حضور فيه)
  completedCount: number; // من أتمّه
  alertsEnabled: boolean; // §١١٫١: معطَّل حتى ٢٠ إتمامًا
  students: {
    studentId: string;
    attendanceDays: number;
    /** أبطأ من ٧٥٪ من أقرانه — يُحسب فقط بعد تفعيل التنبيه (§١١٫٣). */
    slow: boolean;
  }[];
}

/**
 * قياس بابٍ (§١١٫٣): أيام حضور كلّ طالبٍ فيه، ووسيط الأقران — **بلا حكم**.
 * التنبيه على الشريحة العليا (أبطأ من ٧٥٪) لا يُفعَّل إلا بعد ٢٠ إتمامًا (§١١٫١).
 */
export async function getChapterMeasurement(
  stageId: string,
  db: PrismaClient = prisma,
): Promise<ChapterMeasurement> {
  const rows = await db.stageProgress.findMany({
    where: { stageId, startedAt: { not: null } },
    select: { studentId: true, attendanceDays: true, state: true },
  });
  const days = rows.map((r) => r.attendanceDays);
  const peerMedian = computeMedian(days);
  const completedCount = rows.filter((r) => r.state === ProgressState.COMPLETED).length;
  const alertsEnabled = completedCount >= PEER_ALERT_MIN_COMPLETIONS;

  // حدّ الشريحة العليا (المئين ٧٥) — يُحسب فقط عند تفعيل التنبيه.
  let p75 = Number.POSITIVE_INFINITY;
  if (alertsEnabled && days.length > 0) {
    const s = [...days].sort((a, b) => a - b);
    p75 = s[Math.min(s.length - 1, Math.floor(s.length * 0.75))];
  }

  return {
    stageId,
    peerMedian,
    cohortSize: rows.length,
    completedCount,
    alertsEnabled,
    students: rows
      .map((r) => ({
        studentId: r.studentId,
        attendanceDays: r.attendanceDays,
        slow: alertsEnabled && r.attendanceDays > p75,
      }))
      .sort((a, b) => b.attendanceDays - a.attendanceDays),
  };
}

export interface StudentChapterMeasurement {
  attendanceDays: number;
  peerMedian: number | null; // وسيط الأقران (عداه)
  alertsEnabled: boolean;
}

/**
 * سطر العرض للمدير (§١١٫٣): «خالد في الباب الثاني منذ ١٨ يوم حضور. وسيط أقرانه ٩.»
 * الوسيط محسوبٌ على الأقران (عدا الطالب نفسه). null إن لم يكن للطالب تقدّمٌ في الباب.
 */
export async function getStudentChapterMeasurement(
  studentId: string,
  stageId: string,
  db: PrismaClient = prisma,
): Promise<StudentChapterMeasurement | null> {
  const self = await db.stageProgress.findUnique({
    where: { studentId_stageId: { studentId, stageId } },
    select: { attendanceDays: true, startedAt: true },
  });
  if (!self || self.startedAt === null) return null;

  const peers = await db.stageProgress.findMany({
    where: { stageId, startedAt: { not: null }, studentId: { not: studentId } },
    select: { attendanceDays: true, state: true },
  });
  const completedCount = peers.filter((p) => p.state === ProgressState.COMPLETED).length;

  return {
    attendanceDays: self.attendanceDays,
    peerMedian: computeMedian(peers.map((p) => p.attendanceDays)),
    alertsEnabled: completedCount >= PEER_ALERT_MIN_COMPLETIONS,
  };
}
