import { enrolledIn } from "./admin-modes";
import { serverText, type ServerText } from "@/i18n/server";
import {
  AutoEventType,
  ProgramKey,
  ProgressState,
  RecitationGrade,
  Role,
  StageKind,
  StudentState,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate, makkahDayStart } from "@/lib/makkah-day";

import { isActiveArifForCircle, autoDismissArifIfBelowThreshold } from "./arif";
import { canSubstitute } from "./circle-substitute";
import { grantAuto, reverseConflictingAutoGrants, HIFZ_EVENT_GROUP, TARSEEKH_EVENT_GROUP, MURAJAAH_EVENT_GROUP } from "./economy";
import { applyDueTransition } from "./program-placement";
import { displayBoundary } from "./maraqi";
import { getConsolidation, getWeeklyReview, type ConsolidationView, type WeeklyReview } from "./tarseekh";
import { lockStudent, openDueHasads } from "./hasad-cases";
import { assertHifzOpen } from "./hasad-hold";
import { lastRestart } from "./maraqi-phase";
import { maybeAutoAdvanceTrack } from "./maraqi-track-ladder";
import { deferredStudentIdsForDate } from "./session-deferral";
import { emitEvent } from "./events";
import { verr, aerr } from "./errors";
import { assertClassDay } from "./class-days";

/** مفتاح اليوم (YYYY-MM-DD) بتوقيت مكّة — مرجع منع ازدواج المنح التلقائيّ للمهمّة (مرّةً لليوم). */
const dayKey = (d: Date) => makkahDayDate(d);

// ═══════════════ الجلسة اليومية (م٤ب — DESIGN §٨٫٣) ═══════════════
//
// جلسة مراقي ثلاثية: الحفظ (المعلم وحده — لا يُوكَّل، م٢) + الترسيخ + المراجعة.
// هذه الدفعة (بقرار النطاق): الشاشة + التسجيل الأساسي — الحفظ (النطاق/المحاولات/أتقن)
// والترسيخ/المراجعة «تمّ/لم يتم». نافذة الترسيخ الآلية (٩ أيام) والخُمس وتوكيل العريف
// مؤجَّلة لدفعةٍ تالية (وقاعدة النافذة حينها: **بالمقاطع** — آخر ٩ مقاطع محفوظة).

/** يحوّل مدخلًا إلى مفتاح يوم الجلسة (منتصف ليل UTC لليوم المكّيّ) — يطابق @db.Date (ق: يوم مكّة). */
function toDateOnly(input: string | Date): Date {
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) throw verr("invalidDate");
  return makkahDayStart(d);
}

/** ترتيب موضعٍ قرآنيّ: (سورة، آية) ≤ (سورة، آية). */
function pointLE(s1: number, a1: number, s2: number, a2: number): boolean {
  return s1 < s2 || (s1 === s2 && a1 <= a2);
}
function inRange(
  s: number, a: number,
  fromS: number, fromA: number, toS: number, toA: number,
): boolean {
  return pointLE(fromS, fromA, s, a) && pointLE(s, a, toS, toA);
}

// ═══════════════ حدود الرصد ═══════════════

interface StudentCircle {
  studentId: string;
  circleId: string;
  programKey: ProgramKey;
}

/**
 * الحلقة النشطة للطالب وبرنامجها (أو خطأ إن لم يكن منتسبًا). **البرنامج من القيد** (ق١،
 * Enrollment.programId المصدر الوحيد)، مع ارتدادٍ دفاعيّ لبرنامج الحلقة الافتراضيّ إن لم
 * يُبذَر بعد. المُوصِّل المركزيّ: تغييره هنا يُحدِّث كلّ من يشتقّ برنامج الطالب.
 */
async function activeCircle(
  studentId: string,
  db: PrismaClient | Prisma.TransactionClient,
): Promise<StudentCircle> {
  // ضابط ٢: كلّ قراءةٍ لبرنامج الطالب تمرّ بالمحلّل الواحد — يطبّق الانتقال المعلَّق إن حان أوّلاً.
  await applyDueTransition(db, studentId);
  const enrollment = await db.enrollment.findFirst({
    where: { studentId, endedAt: null },
    select: {
      circleId: true,
      program: { select: { key: true } },
    },
  });
  if (!enrollment) throw verr("sessionStudentNotEnrolledActive");
  // البرنامج صفةٌ في القيد (لا ارتداد للحلقة): قيدٌ بلا برنامجٍ خطأُ بيانات.
  const programKey = enrollment.program?.key;
  if (!programKey) throw verr("enrollmentHasNoProgram");
  // طالب مدّكر بلا حلقة لا تُسجَّل له جلسةٌ عبر مسار الحلقة.
  if (!enrollment.circleId) throw verr("sessionStudentHasNoCircle");
  return { studentId, circleId: enrollment.circleId, programKey };
}

/**
 * المعلم يرصد جلسة طلابه فقط (§٨٫٣: الحفظ على المعلم وحده). المدير/المشرف كادرٌ مخوّل.
 * معلمٌ ليس معلمَ الطالب ← يُرفض في الخادم (اختبار القبول).
 */
export async function assertTeachesStudent(
  actorId: string,
  studentId: string,
  db: PrismaClient | Prisma.TransactionClient = prisma,
  /** اليوم المرصود: يُجيز البديلَ الموكَّل. وبدونه لا يُجاز (كالحصاد وخريطة الضعف). */
  date?: string | Date,
): Promise<StudentCircle> {
  const sc = await activeCircle(studentId, db);
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) return sc;
  if (sc.programKey === ProgramKey.MUDDAKIR) throw aerr("sessionOwnStudentsOnly"); // حافظ مُدَّكِر ليس من طلاب الحلقة

  const link = await db.circleTeacher.findFirst({
    where: { circleId: sc.circleId, teacherId: actorId, endedAt: null },
    select: { circleId: true },
  });
  if (!link && !(date && (await canSubstitute(actorId, sc.circleId, date, db)))) throw aerr("sessionOwnStudentsOnly");
  return sc;
}

// ═══════════════ موضع الطالب الحاليّ ═══════════════

export interface StudentPosition {
  program: ProgramKey;
  started: boolean;
  /** المرحلة الحالية — الحزب (مراقي) أو الباب (القاعدة المدنية). null إن لم يبدأ. */
  current: {
    stageId: string;
    label: string;
    hizb: number | null; // لمراقي (شاشة المعلم)
    fromSurah: number | null;
    fromAyah: number | null;
    toSurah: number | null;
    toAyah: number | null;
  } | null;
}

/**
 * موضع الطالب الحاليّ في سلّمه (§٨٫٢). لمراقي (تنازليّ): المرحلة الفرعية التي تحوي
 * **جبهة الحفظ** = أدنى موضعٍ حُفظ (min سورة:آية عبر جلساته). للقاعدة المدنية: الباب
 * الجاري (StageProgress IN_PROGRESS). فارغٌ بأمان قبل أول جلسة/تقدّم.
 */
export async function getStudentPosition(
  studentId: string,
  db: PrismaClient = prisma,
): Promise<StudentPosition> {
  const sc = await activeCircle(studentId, db);

  if (sc.programKey === ProgramKey.MARAQI) {
    const restart = await lastRestart(db, studentId); // §١٤: ما قبل الإعادة لا يُحتسب في الموضع
    const sessions = await db.dailySession.findMany({
      where: { studentId, hifzFromSurah: { not: null }, ...(restart ? { date: { gte: restart.since } } : {}) },
      select: { hifzFromSurah: true, hifzFromAyah: true },
    });
    if (restart) sessions.push({ hifzFromSurah: restart.startSurah, hifzFromAyah: restart.startAyah });
    if (sessions.length === 0) return { program: sc.programKey, started: false, current: null };

    // جبهة الحفظ = أدنى (سورة، آية) بدايةً (مراقي ينزل من الناس إلى البقرة).
    let fS = Infinity, fA = Infinity;
    for (const s of sessions) {
      const s1 = s.hifzFromSurah as number, a1 = s.hifzFromAyah ?? 1;
      if (s1 < fS || (s1 === fS && a1 < fA)) { fS = s1; fA = a1; }
    }

    const program = await db.program.findUnique({ where: { key: ProgramKey.MARAQI }, select: { id: true } });
    const subs = program
      ? await db.stage.findMany({
          where: { programId: program.id, kind: StageKind.SUB_STAGE },
          select: {
            id: true, nameAr: true, hizbNumber: true,
            fromSurah: true, fromAyah: true, toSurah: true, toAyah: true,
          },
        })
      : [];
    const cur = subs.find(
      (s) =>
        s.fromSurah != null && s.fromAyah != null && s.toSurah != null && s.toAyah != null &&
        inRange(fS, fA, s.fromSurah, s.fromAyah, s.toSurah, s.toAyah),
    );
    return {
      program: sc.programKey,
      started: true,
      current: cur
        ? {
            stageId: cur.id, label: displayBoundary(cur.nameAr), hizb: cur.hizbNumber,
            fromSurah: cur.fromSurah, fromAyah: cur.fromAyah, toSurah: cur.toSurah, toAyah: cur.toAyah,
          }
        : null,
    };
  }

  // القاعدة المدنية: الباب الجاري.
  const progress = await db.stageProgress.findFirst({
    where: {
      studentId,
      state: ProgressState.IN_PROGRESS,
      stage: { kind: StageKind.CHAPTER, program: { key: ProgramKey.QAIDAH_MADANIYYAH } },
    },
    select: { stage: { select: { id: true, nameAr: true } } },
    orderBy: { stage: { ordinal: "asc" } },
  });
  return {
    program: sc.programKey,
    started: progress != null,
    current: progress
      ? {
          stageId: progress.stage.id, label: progress.stage.nameAr, hizb: null,
          fromSurah: null, fromAyah: null, toSurah: null, toAyah: null,
        }
      : null,
  };
}

// ═══════════════ تسجيل الجلسة ═══════════════

async function upsertSession(
  tx: Prisma.TransactionClient,
  studentId: string,
  circleId: string,
  date: Date,
  data: Prisma.DailySessionUncheckedUpdateInput & Prisma.DailySessionUncheckedCreateInput,
): Promise<void> {
  await tx.dailySession.upsert({
    where: { studentId_date: { studentId, date } },
    update: data,
    create: { ...data, studentId, circleId, date },
  });
}

export interface HifzInput {
  studentId: string;
  date: string | Date;
  fromSurah: number;
  fromAyah: number;
  toSurah: number;
  toAyah: number;
  attempts: number;
  mastered: boolean;
  teacherId: string;
}

/** الحكم ١: الفرص الثلاث — أي خطأ = رسوب المحاولة، وثلاثُ محاولاتٍ حدٌّ أقصى. */
export const MAX_HIFZ_ATTEMPTS = 3;

interface PriorHifz {
  fromSurah: number; fromAyah: number; toSurah: number; toAyah: number;
}

/**
 * أحدثُ جلسة حفظٍ سابقة لم تُتقَن (رسبت فرصها الثلاث). إن وُجدت فالحكم ١ يوجب إعادة
 * **نفس المقطع** في يوم الحلقة التالي — لا حفظ جديد. تعيد نطاقها، أو null إن أُتقن السابق.
 */
async function priorUnmasteredRange(
  studentId: string, date: Date, db: PrismaClient | Prisma.TransactionClient,
): Promise<PriorHifz | null> {
  const prior = await db.dailySession.findFirst({
    where: { studentId, hifzFromSurah: { not: null }, date: { lt: date } },
    orderBy: { date: "desc" },
    select: {
      date: true, hifzMastered: true,
      hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true,
    },
  });
  if (!prior || prior.hifzMastered === true) return null;
  // §١٤: من أُعيد بعد الحصاد يبدأ من نقطة الإعادة، لا من مقطعٍ رسب فيه قبلها.
  const restart = await lastRestart(db, studentId);
  if (restart && prior.date < restart.since) return null;
  // والتسكين يعيد الحساب من موضعه: مقطعٌ رسب فيه قبل يوم التسكين لا يُلزم بإعادته (كالجبهة في today-target).
  const placement = await db.maraqiPlacement.findUnique({ where: { studentId }, select: { updatedAt: true } });
  if (placement && prior.date < toDateOnly(placement.updatedAt)) return null;
  return {
    fromSurah: prior.hifzFromSurah as number, fromAyah: prior.hifzFromAyah as number,
    toSurah: prior.hifzToSurah as number, toAyah: prior.hifzToAyah as number,
  };
}

/**
 * الحفظ — المعلم وحده (§٨٫٣): النطاق + عدد المحاولات + أتقن. لمراقي فقط.
 * الحكم ١ (قواعد مطلقة): المحاولات ١..٣؛ ولا حفظ جديد قبل إتقان مقطع اليوم السابق —
 * إن رسب أمس فاليوم يعيد **نفس المقطع** لا غيره.
 */
export async function recordHifz(input: HifzInput, db: PrismaClient = prisma): Promise<void> {
  const sc = await assertTeachesStudent(input.teacherId, input.studentId, db, input.date);
  await assertClassDay(input.date, db);
  if (sc.programKey !== ProgramKey.MARAQI) {
    throw verr("sessionDailyForMaraqi");
  }
  const student = await db.student.findUnique({ where: { id: input.studentId }, select: { state: true } });
  if (student?.state !== StudentState.IN_MARAQI) {
    // إن كان الطالب في مراقي لكن حالته ليست IN_MARAQI (AWAITING_PACE_TEST, PACE_RETEST_SCHEDULED, ...)
    // يُرمى خطأ مميَّز يُشير لفتح الإعداد، وإلا رسالة عامة.
    const maraqi_active_states: StudentState[] = [
      StudentState.AWAITING_PACE_TEST,
      StudentState.PACE_RETEST_SCHEDULED,
    ];
    if (student && maraqi_active_states.includes(student.state)) {
      throw verr("hifzStudentStateBlocked");
    }
    throw verr("hifzForMaraqiStudent");
  }
  if (!pointLE(input.fromSurah, input.fromAyah, input.toSurah, input.toAyah)) {
    throw verr("hifzRangeReversed");
  }
  if (!Number.isInteger(input.attempts) || input.attempts < 1 || input.attempts > MAX_HIFZ_ATTEMPTS) {
    throw verr("hifzAttemptsRange");
  }
  const date = toDateOnly(input.date);

  // الحكم ١: لا حفظ جديد قبل إتقان السابق — يُعاد نفس المقطع المحدّد تماماً (بداية ونهاية).
  const repeat = await priorUnmasteredRange(input.studentId, date, db);
  if (repeat) {
    const sameRange =
      repeat.fromSurah === input.fromSurah && repeat.fromAyah === input.fromAyah &&
      repeat.toSurah === input.toSurah && repeat.toAyah === input.toAyah;
    if (!sameRange) {
      console.error("[hifz-gate] hifzNoNewBeforeMastery", {
        studentId: input.studentId, date: input.date,
        expected: `${repeat.fromSurah}:${repeat.fromAyah}→${repeat.toSurah}:${repeat.toAyah}`,
        got: `${input.fromSurah}:${input.fromAyah}→${input.toSurah}:${input.toAyah}`,
      });
      throw verr("hifzNoNewBeforeMastery");
    }
  }
  await db.$transaction(async (tx) => {
    await lockStudent(tx, input.studentId);
    // الحكم ١٠: الموقوف للحصاد لا يُسجَّل له حفظ. ولا يُحسب إعادةُ إرسال ما سُجّل كما هو حفظاً جديداً.
    const saved = await tx.dailySession.findUnique({
      where: { studentId_date: { studentId: input.studentId, date } },
      select: { hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true, hifzMastered: true },
    });
    const resent = saved?.hifzFromSurah === input.fromSurah && saved.hifzFromAyah === input.fromAyah &&
      saved.hifzToSurah === input.toSurah && saved.hifzToAyah === input.toAyah && saved.hifzMastered === input.mastered;
    if (!resent) await assertHifzOpen(input.studentId, tx);
    await upsertSession(tx, input.studentId, sc.circleId, date, {
      studentId: input.studentId, circleId: sc.circleId, date,
      hifzFromSurah: input.fromSurah, hifzFromAyah: input.fromAyah,
      hifzToSurah: input.toSurah, hifzToAyah: input.toAyah,
      hifzAttempts: input.attempts, hifzMastered: input.mastered, hifzTeacherId: input.teacherId,
    });
    await emitEvent(tx, {
      type: "HIFZ_RECORDED",
      subjectType: "Student",
      subjectId: input.studentId,
      actorId: input.teacherId,
      payload: { attempts: input.attempts, mastered: input.mastered },
    });
    // منح/خصم تلقائيّ للحفظ (م ب): أتقن ⟵ HIFZ_DONE، لم يُتقن ⟵ HIFZ_MISSED. عكسُ السابق
    // المتنافي في اليوم أوّلاً (م ج، ق٥): تبديل أتقن/لم يُتقن لا يُراكم النقاط.
    const hifzEvt = input.mastered ? AutoEventType.HIFZ_DONE : AutoEventType.HIFZ_MISSED;
    await reverseConflictingAutoGrants(tx, { studentId: input.studentId, dayKey: dayKey(date), group: HIFZ_EVENT_GROUP, keepEvent: hifzEvt, actorId: input.teacherId });
    await grantAuto(tx, hifzEvt, input.studentId, dayKey(date));
    // الحكم ١٠: إتمام حزبٍ أو مرحلةٍ بهذا الحفظ يستحقّ حصاداً، ويتوقّف الحفظ الجديد حتى ينجح.
    if (input.mastered && !resent) await openDueHasads(tx, { studentId: input.studentId, actorId: input.teacherId, date, range: input });
    // مراقي ٢ (القرار ب): الانتقال الآليّ في السلّم عند النبأ/المجادلة (الحدود غير المبوَّبة).
    await maybeAutoAdvanceTrack(tx, { studentId: input.studentId, actorId: input.teacherId });
  });
}

export interface ConsolidationInput {
  studentId: string;
  date: string | Date;
  done: boolean;
  /** المعلّم الذي يسجّل ويتحمّل المسؤولية (يُتحقَّق: معلّم الطالب — الحكم ٦). */
  actorId: string;
  /** من سمّع فعلاً: المعلّم نفسه أو مُسنَدٌ إليه (بما فيهم العريف). افتراضه actorId. */
  listenerId?: string;
}

/**
 * منطق التسميع (الحكمان ٦ و٨): **مرن** — لا يشترط الحياد. يُسجّله ويتحمّل مسؤوليته
 * **معلّم الحلقة** (أو المدير)، **أو عريفٌ مُسنَدٌ نشطٌ في حلقة الطالب** (الحكم ٨). يختلف
 * عن **الاختبار** (assertCanExamine) الذي يشترط الحياد. فالمعلّم/العريف يُسمِّع الترسيخ
 * والمراجعة (مسموح)، ولا يُسمِّع العريفُ الحفظَ الجديد (recordHifz للمعلّم وحده)، ولا يختبر.
 */
export async function assertCanRecordListening(
  actorId: string,
  studentId: string,
  db: PrismaClient = prisma,
  date?: string | Date,
): Promise<StudentCircle> {
  const sc = await activeCircle(studentId, db);
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (actor?.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) return sc;
  const teaches = await db.circleTeacher.findFirst({
    where: { circleId: sc.circleId, teacherId: actorId, endedAt: null },
    select: { circleId: true },
  });
  if (teaches || (date && (await canSubstitute(actorId, sc.circleId, date, db)))) return sc;
  if (await isActiveArifForCircle(actorId, sc.circleId, db)) return sc; // الحكم ٨
  throw aerr("recitationByTeacherOrArif");
}

/** الترسيخ — «تمّ/لم يتم فقط» (§٨٫٣). تسميعٌ مرن: المعلّم يُسمِّع أو يُسنِد (الحكم ٦). */
export async function recordTarseekh(input: ConsolidationInput, db: PrismaClient = prisma): Promise<void> {
  const sc = await assertCanRecordListening(input.actorId, input.studentId, db, input.date);
  await assertClassDay(input.date, db);
  const listener = input.listenerId ?? input.actorId;
  const date = toDateOnly(input.date);
  await db.$transaction(async (tx) => {
    await upsertSession(tx, input.studentId, sc.circleId, date, {
      studentId: input.studentId, circleId: sc.circleId, date,
      tarseekhDone: input.done, tarseekhListenerId: listener,
      ...(input.done ? {} : { tarseekhGrade: null }), // لا درجة لما لم يتمّ
    });
    await emitEvent(tx, {
      type: "TARSEEKH_RECORDED", subjectType: "Student", subjectId: input.studentId,
      actorId: input.actorId,
      payload: { done: input.done, listenerId: listener, delegated: listener !== input.actorId },
    });
    // منح/خصم تلقائيّ للترسيخ (م ب): تمّ ⟵ TARSEEKH_DONE، لم يتمّ ⟵ TARSEEKH_MISSED. عكسُ
    // السابق المتنافي في اليوم أوّلاً (م ج، ق٥): التبديل لا يُراكم.
    const tarseekhEvt = input.done ? AutoEventType.TARSEEKH_DONE : AutoEventType.TARSEEKH_MISSED;
    await reverseConflictingAutoGrants(tx, { studentId: input.studentId, dayKey: dayKey(date), group: TARSEEKH_EVENT_GROUP, keepEvent: tarseekhEvt, actorId: input.actorId });
    await grantAuto(tx, tarseekhEvt, input.studentId, dayKey(date));
  });
}

export interface MurajaahInput {
  studentId: string;
  date: string | Date;
  /** مقدار ما رُوجِع اليوم (عدد المقاطع) — يتراكم أسبوعيًّا (الحكم ٤ الموسّع). */
  count: number;
  actorId: string;
  listenerId?: string;
}

/**
 * المراجعة — الحكم ٤ الموسّع: يُرصد **مقدار** ما سُمِّع اليوم (لا بوليّ فقط)، فيتراكم
 * أسبوعيًّا. تسميعٌ مرن: المعلّم يُسمِّع أو يُسنِد (الحكم ٦). done مشتقّ (مقدارٌ موجب = تمّ).
 */
export async function recordMurajaah(input: MurajaahInput, db: PrismaClient = prisma): Promise<void> {
  const sc = await assertCanRecordListening(input.actorId, input.studentId, db, input.date);
  await assertClassDay(input.date, db);
  if (!Number.isInteger(input.count) || input.count < 0) {
    throw verr("murajaahAmountInvalid");
  }
  const listener = input.listenerId ?? input.actorId;
  const date = toDateOnly(input.date);
  await db.$transaction(async (tx) => {
    await upsertSession(tx, input.studentId, sc.circleId, date, {
      studentId: input.studentId, circleId: sc.circleId, date,
      murajaahCount: input.count, murajaahDone: input.count > 0, murajaahListenerId: listener,
      ...(input.count > 0 ? {} : { murajaahGrade: null }),
    });
    await emitEvent(tx, {
      type: "MURAJAAH_RECORDED", subjectType: "Student", subjectId: input.studentId,
      actorId: input.actorId,
      payload: { count: input.count, listenerId: listener, delegated: listener !== input.actorId },
    });
    // منح/خصم تلقائيّ للمراجعة (م ب): مقدارٌ موجب ⟵ MURAJAAH_DONE، صفرٌ ⟵ MURAJAAH_MISSED. عكسُ
    // السابق المتنافي في اليوم أوّلاً (م ج، ق٥): التبديل لا يُراكم.
    const murajaahEvt = input.count > 0 ? AutoEventType.MURAJAAH_DONE : AutoEventType.MURAJAAH_MISSED;
    await reverseConflictingAutoGrants(tx, { studentId: input.studentId, dayKey: dayKey(date), group: MURAJAAH_EVENT_GROUP, keepEvent: murajaahEvt, actorId: input.actorId });
    await grantAuto(tx, murajaahEvt, input.studentId, dayKey(date));
  });
}

// ═══════════════ درجة الترسيخ والمراجعة (اختياريّة) ═══════════════

export interface GradeInput { studentId: string; date: string | Date; task: "tarseekh" | "murajaah"; grade: RecitationGrade | null; actorId: string }

/** درجةٌ لما سُجِّل «تمّ»، وnull تمسحها. وصفٌ للتقرير: لا تمنح نقاطاً ولا تغيّر نتيجة. */
export async function setRecitationGrade(input: GradeInput, db: PrismaClient = prisma): Promise<void> {
  await assertCanRecordListening(input.actorId, input.studentId, db, input.date);
  await assertClassDay(input.date, db);
  if (input.grade !== null && !Object.values(RecitationGrade).includes(input.grade)) throw verr("gradeInvalid");
  const mine = { studentId: input.studentId, date: toDateOnly(input.date) };
  await db.$transaction(async (tx) => {
    const { count } = input.task === "tarseekh"
      ? await tx.dailySession.updateMany({ where: { ...mine, tarseekhDone: true }, data: { tarseekhGrade: input.grade } })
      : await tx.dailySession.updateMany({ where: { ...mine, murajaahDone: true }, data: { murajaahGrade: input.grade } });
    if (count === 0) throw verr("gradeNeedsDone");
    await emitEvent(tx, { type: "RECITATION_GRADED", subjectType: "Student", subjectId: input.studentId, actorId: input.actorId, payload: { task: input.task, grade: input.grade } });
  });
}

// ═══════════════ الترميم الموضعيّ (الحكم ٥) ═══════════════

/** الحكم ٥: نافذة عدّ الأخطاء = آخر ١٠ جلسات حفظ (تطابق نافذة الترسيخ). */
export const REVIEW_ERROR_WINDOW = 10;

export interface ReviewErrorInput {
  studentId: string;
  sessionId: string; // جلسة الحفظ (المقطع) التي رُوجِعت
  date: string | Date; // يوم رصد المراجعة
  errorCount: number; // أخطاء هذه المراجعة (تُسجَّل سطورًا)
  actorId: string; // المعلّم أو المُسنَد (الحكم ٦)
}

/**
 * رصد أخطاء مراجعة مقطعٍ (الحكم ٥، قرار محمد): العدّ **تراكميّ** على المقطع داخل نافذة
 * **آخر ١٠ جلسات حفظ**. كل خطأٍ سطرٌ في ReviewError (تاريخٌ ومَن رصد). بلوغ خطأين داخل
 * النافذة ⟵ يعود المقطع **حفظًا جديدًا** (repairedAt) فيخرج من الراسخ، ويُصفَّر سجلّه.
 * خطأٌ قديمٌ خرج من النافذة (سبقه ١٠ جلسات) لا يُحتسب. تسميعٌ مرن (الحكم ٦).
 */
export async function recordReviewError(
  input: ReviewErrorInput,
  db: PrismaClient = prisma,
): Promise<{ reverted: boolean }> {
  await assertCanRecordListening(input.actorId, input.studentId, db, input.date);
  await assertClassDay(input.date, db);
  if (!Number.isInteger(input.errorCount) || input.errorCount < 0) {
    throw verr("murajaahErrorsInvalid");
  }
  const seg = await db.dailySession.findUnique({
    where: { id: input.sessionId },
    select: { studentId: true, hifzMastered: true, repairedAt: true },
  });
  if (!seg || seg.studentId !== input.studentId || seg.hifzMastered !== true) {
    throw verr("savedSegmentNotFound");
  }
  if (seg.repairedAt !== null) return { reverted: false }; // مُرمَّمٌ سلفًا — خارج الراسخ.

  const reviewDate = toDateOnly(input.date);

  const result = await db.$transaction(async (tx) => {
    // ١) سجّل أخطاء هذه المراجعة (سطرٌ لكل خطأ).
    for (let i = 0; i < input.errorCount; i++) {
      await tx.reviewError.create({
        data: { sessionId: input.sessionId, recordedBy: input.actorId, date: reviewDate },
      });
    }

    // ٢) نافذة آخر ١٠ جلسات حفظ (المُتقَنة غير المُرمَّمة) — بدايتها تاريخ العاشرة من الآخر.
    const mastered = await tx.dailySession.findMany({
      where: { studentId: input.studentId, hifzMastered: true, repairedAt: null, hifzFromSurah: { not: null } },
      orderBy: { date: "asc" },
      select: { date: true },
    });
    const n = mastered.length;
    const windowStart = mastered[Math.max(0, n - REVIEW_ERROR_WINDOW)].date;

    // ٣) عدّ أخطاء المقطع داخل النافذة (تاريخها ≥ بداية النافذة).
    const countInWindow = await tx.reviewError.count({
      where: { sessionId: input.sessionId, date: { gte: windowStart } },
    });

    if (countInWindow >= 2) {
      // الحكم ٥: خطآن داخل النافذة ⟵ يعود حفظًا جديدًا، ويُصفَّر سجلّ المقطع.
      await tx.dailySession.update({ where: { id: input.sessionId }, data: { repairedAt: reviewDate } });
      await tx.reviewError.deleteMany({ where: { sessionId: input.sessionId } });
      await emitEvent(tx, {
        type: "SEGMENT_REVERTED_TO_NEW",
        subjectType: "Student", subjectId: input.studentId, actorId: input.actorId,
        payload: { sessionId: input.sessionId },
      });
      return { reverted: true };
    }

    // خطأٌ واحد داخل النافذة ⟵ تنبيهٌ فقط، يبقى راسخًا.
    await emitEvent(tx, {
      type: "REVIEW_ERROR_LOGGED",
      subjectType: "Student", subjectId: input.studentId, actorId: input.actorId,
      payload: { sessionId: input.sessionId, countInWindow },
    });
    return { reverted: false };
  });

  // العزل الآليّ (الحكم ٨): الترميم هو الحدث الوحيد الذي يُنقص الراسخ ⟵ افحص العرافة فورًا
  // بعد التزام المعاملة (يرى الحالة بعد خروج المقطع من الراسخ)، لا بفحصٍ دوريّ.
  if (result.reverted) {
    await autoDismissArifIfBelowThreshold(input.studentId, db);
  }
  return result;
}

// ─── ضبط أخطاء وحدة (مطلق/idempotent) ───────────────────────────────────────

export interface SetUnitErrorsInput {
  studentId: string;
  sessionId: string;
  /** عدد الأخطاء المطلوب لهذه الوحدة اليوم (٠–٣). صفرٌ يحذف أخطاء اليوم فقط. */
  errorCount: number;
  date: string;
  actorId: string;
}

export interface SetUnitErrorsResult {
  /** الوحدة مُرمَّمة حالياً (shar7 → حفظٌ جديد). */
  reverted: boolean;
  /** تمّ إلغاء ترميمٍ حدث اليوم لأنّ الأخطاء أُنقصت دون العتبة. */
  undidRevert: boolean;
}

/**
 * يضبط عدد أخطاء مراجعة وحدةٍ لليوم بشكلٍ مطلق (idempotent). يحذف أخطاء اليوم أوّلاً ثم
 * يُنشئ العدد المطلوب، محترماً منطق النافذة والترميم القائم (الحكم ٥). القيمة ٠ تُصفّر اليوم.
 *
 * الترميم القائم (من يومٍ سابق): يُسجَّل الخطأ لكن حالة الترميم لا تتغيّر.
 * الترميم من اليوم نفسه: يُلغى إن أُنقص الخطأ دون العتبة (المعلّم يراجع حكمه).
 */
export async function setUnitErrors(
  input: SetUnitErrorsInput,
  db: PrismaClient = prisma,
): Promise<SetUnitErrorsResult> {
  await assertCanRecordListening(input.actorId, input.studentId, db, input.date);
  await assertClassDay(input.date, db);
  if (!Number.isInteger(input.errorCount) || input.errorCount < 0 || input.errorCount > 3) {
    throw verr("murajaahErrorsInvalid");
  }
  const seg = await db.dailySession.findUnique({
    where: { id: input.sessionId },
    select: { studentId: true, hifzMastered: true },
  });
  if (!seg || seg.studentId !== input.studentId || seg.hifzMastered !== true) {
    throw verr("savedSegmentNotFound");
  }

  const reviewDate = toDateOnly(input.date);

  const result = await db.$transaction(async (tx) => {
    // أعد قراءة repairedAt داخل المعاملة لتجنّب بيانات متقادمة
    const fresh = await tx.dailySession.findUnique({
      where: { id: input.sessionId },
      select: { repairedAt: true },
    });
    const repairedAt = fresh?.repairedAt ?? null;
    const wasReverted = repairedAt !== null;
    // هل الترميم حدث اليوم؟ (المعلّم يصحّح قراره في الجلسة نفسها)
    const revertedToday =
      wasReverted && toDateOnly(repairedAt!).getTime() === reviewDate.getTime();

    if (wasReverted && !revertedToday) {
      // ترميمٌ قديم (من يومٍ آخر) — لا نعدّله
      return { reverted: true, undidRevert: false, newRevert: false };
    }

    // ١) احذف أخطاء هذا اليوم فقط (idempotent)
    await tx.reviewError.deleteMany({
      where: { sessionId: input.sessionId, date: reviewDate },
    });

    // ٢) أنشئ أخطاء اليوم الجديدة
    for (let i = 0; i < input.errorCount; i++) {
      await tx.reviewError.create({
        data: { sessionId: input.sessionId, recordedBy: input.actorId, date: reviewDate },
      });
    }

    // ٣) نافذة آخر ١٠ جلسات حفظ (المُتقَنة وغير المُرمَّمة)
    const mastered = await tx.dailySession.findMany({
      where: { studentId: input.studentId, hifzMastered: true, repairedAt: null, hifzFromSurah: { not: null } },
      orderBy: { date: "asc" },
      select: { date: true },
    });
    const n = mastered.length;
    const windowStart = n > 0 ? mastered[Math.max(0, n - REVIEW_ERROR_WINDOW)].date : reviewDate;
    const countInWindow = await tx.reviewError.count({
      where: { sessionId: input.sessionId, date: { gte: windowStart } },
    });

    // ٤) تطبيق الحكم ٥ أو إلغاؤه
    if (!wasReverted && countInWindow >= 2) {
      // ترميمٌ جديد — بتاريخ يوم المراجعة لا لحظة الإدخال، فيُلغى بتصحيح اليوم نفسه ولو رُصد متأخّراً.
      await tx.dailySession.update({ where: { id: input.sessionId }, data: { repairedAt: reviewDate } });
      await tx.reviewError.deleteMany({ where: { sessionId: input.sessionId } });
      await emitEvent(tx, {
        type: "SEGMENT_REVERTED_TO_NEW",
        subjectType: "Student", subjectId: input.studentId, actorId: input.actorId,
        payload: { sessionId: input.sessionId },
      });
      return { reverted: true, undidRevert: false, newRevert: true };
    }

    if (revertedToday && countInWindow < 2) {
      // إلغاء الترميم — المعلّم أصلح حكمه في اليوم نفسه
      await tx.dailySession.update({ where: { id: input.sessionId }, data: { repairedAt: null } });
      await emitEvent(tx, {
        type: "REVIEW_ERROR_LOGGED",
        subjectType: "Student", subjectId: input.studentId, actorId: input.actorId,
        payload: { sessionId: input.sessionId, countInWindow },
      });
      return { reverted: false, undidRevert: true, newRevert: false };
    }

    if (countInWindow > 0) {
      await emitEvent(tx, {
        type: "REVIEW_ERROR_LOGGED",
        subjectType: "Student", subjectId: input.studentId, actorId: input.actorId,
        payload: { sessionId: input.sessionId, countInWindow },
      });
    }

    return { reverted: wasReverted, undidRevert: false, newRevert: false };
  });

  if (result.newRevert) {
    await autoDismissArifIfBelowThreshold(input.studentId, db);
  }
  return { reverted: result.reverted, undidRevert: result.undidRevert };
}

// ═══════════════ عرض الجلسة (للشاشة) ═══════════════

export interface SessionToday {
  hifzFromSurah: number | null;
  hifzFromAyah: number | null;
  hifzToSurah: number | null;
  hifzToAyah: number | null;
  hifzAttempts: number | null;
  hifzMastered: boolean | null;
  tarseekhDone: boolean | null;
  murajaahDone: boolean | null;
  murajaahCount: number | null;
}

export interface HifzGate {
  /** الحكم ١: يجب إعادة مقطع اليوم السابق (لم يُتقن) قبل أيّ جديد. */
  mustRepeat: boolean;
  range: PriorHifz | null;
}

export interface SessionView {
  student: { id: string; name: string };
  program: ProgramKey;
  position: StudentPosition;
  session: SessionToday | null; // جلسة اليوم إن رُصدت
  /** الترسيخ (آخر ١٠) والمراجعة (خُمس الراسخ) — لمراقي فقط (الأحكام ٢، ٤، ٩). */
  consolidation: ConsolidationView | null;
  /** دورة المراجعة الأسبوعية بالمقدار — لمراقي فقط (الحكم ٤ الموسّع). */
  weeklyReview: WeeklyReview | null;
  /** بوابة الحفظ (الحكم ١): إعادةٌ إلزامية قبل الجديد — لمراقي فقط. */
  hifzGate: HifzGate | null;
}

/** الحكم ١ للعرض: هل على الطالب إعادة مقطع أمس (لم يُتقن) قبل جديد؟ */
export async function getHifzGate(
  studentId: string, date: string | Date, db: PrismaClient = prisma,
): Promise<HifzGate> {
  const range = await priorUnmasteredRange(studentId, toDateOnly(date), db);
  return { mustRepeat: range !== null, range };
}

/** يجمع موضع الطالب وجلسة يومه وترسيخه/مراجعته — للمعلم الذي يفتح الجلسة. */
export async function getSessionView(
  actorId: string,
  studentId: string,
  date: string | Date,
  db: PrismaClient = prisma,
): Promise<SessionView> {
  await assertTeachesStudent(actorId, studentId, db, date);
  const student = await db.student.findUnique({
    where: { id: studentId },
    select: { user: { select: { nameAsInId: true } } },
  });
  if (!student) throw verr("studentNotFound");

  const position = await getStudentPosition(studentId, db);
  const d = toDateOnly(date);
  const row = await db.dailySession.findUnique({
    where: { studentId_date: { studentId, date: d } },
    select: {
      hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true,
      hifzAttempts: true, hifzMastered: true, tarseekhDone: true, murajaahDone: true,
      murajaahCount: true,
    },
  });
  const isMaraqi = position.program === ProgramKey.MARAQI;
  const consolidation = isMaraqi ? await getConsolidation(studentId, db) : null;
  const weeklyReview = isMaraqi ? await getWeeklyReview(studentId, date, db) : null;
  const hifzGate = isMaraqi ? await getHifzGate(studentId, date, db) : null;
  return {
    student: { id: studentId, name: student.user.nameAsInId },
    program: position.program,
    position,
    session: row,
    consolidation,
    weeklyReview,
    hifzGate,
  };
}

/** طلاب حلقةٍ (المعلم يختار منهم) — id + اسم. */
export async function listCircleStudents(
  circleId: string,
  db: PrismaClient = prisma,
): Promise<{ id: string; name: string }[]> {
  const rows = await db.enrollment.findMany({
    where: { circleId, ...enrolledIn("circles") },
    select: { student: { select: { id: true, user: { select: { nameAsInId: true } } } } },
  });
  return rows
    .map((r) => ({ id: r.student.id, name: r.student.user.nameAsInId }))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

// ═══════════════ لوحة الجلسة للحلقة كاملةً (م٦ — التشغيل الذكيّ) ═══════════════
// كل طلاب الحلقة معروضون فوراً بلا اختيار: كلٌّ بحاله (حفظ أمس · المطلوب اليوم ·
// حزبه · مرحلته)، والنظام يقترح الخطوة التالية لكلٍّ. عرضٌ للقراءة، لا يغيّر شيئًا.

export interface BoardStudent {
  studentId: string;
  name: string;
  program: ProgramKey;
  started: boolean;
  stageLabel: string | null;
  hizb: number | null;
  /** حفظ أمس: آخر مقطعٍ حُفظ قبل اليوم (نطاقه وهل أُتقن). */
  yesterday: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number; mastered: boolean } | null;
  todayHifzDone: boolean;
  tarseekhDone: boolean | null;
  /** «مؤجَّل» اليوم: حاضرٌ لم يُسمَّع لضيق الوقت (لا ينقل الموضع). */
  deferredToday: boolean;
  /** المطلوب اليوم (مراقي): عدد مقاطع الترسيخ وخُمس المراجعة. */
  required: { tarseekhCount: number; khums: number } | null;
  weeklyPercent: number | null;
  weeklyComplete: boolean;
  mustRepeat: boolean;
  /** الخطوة التالية التي يقترحها النظام لهذا الطالب. */
  nextStep: string;
}

export interface CircleSessionBoard {
  circle: { id: string; nameAr: string } | null;
  students: BoardStudent[];
}

/** الخطوة التالية المقترحة لطالب — أولويّةٌ واحدةٌ واضحة (قاعدة: النظام يوجّه). */
function suggestNextStep(v: SessionView, t: ServerText): string {
  if (v.program !== ProgramKey.MARAQI) return t("stepQaidah");
  if (!v.position.started) return t("stepNotStarted");
  if (v.hifzGate?.mustRepeat) return t("stepRepeat");
  const memorizedToday = v.session?.hifzFromSurah != null;
  if (!memorizedToday) return t("stepNew");
  if (v.session?.tarseekhDone !== true) return t("stepTarseekh");
  if (v.weeklyReview && !v.weeklyReview.complete) return t("stepReview");
  return t("stepDone");
}

/**
 * لوحة الجلسة لحلقةٍ كاملة في يومٍ: كل طلابها، كلٌّ بحاله وخطوته التالية.
 * استعلامان مجمَّعان (جلسة اليوم + حفظ أمس) + معالجةٌ متوازية لكل طالب.
 * الحارس: مرّةٌ واحدة على مستوى الحلقة (لا N×assertTeachesStudent).
 */
export async function getCircleSessionBoard(
  actorId: string, circleId: string, date: string | Date, db: PrismaClient = prisma,
): Promise<CircleSessionBoard> {
  // ١. حارسٌ واحد على مستوى الحلقة بدلاً من N حارس per-student
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) {
    const link = await db.circleTeacher.findFirst({
      where: { circleId, teacherId: actorId, endedAt: null }, select: { circleId: true },
    });
    if (!link && !(await canSubstitute(actorId, circleId, date, db))) throw aerr("sessionOwnStudentsOnly");
  }

  const [circle, roster] = await Promise.all([
    db.circle.findUnique({ where: { id: circleId }, select: { id: true, nameAr: true } }),
    listCircleStudents(circleId, db),
  ]);
  const d = toDateOnly(date);
  const studentIds = roster.map((s) => s.id);

  const t = await serverText();
  // ٢. استعلامان مجمَّعان (بدلاً من 2N استعلاماً مستقلاً)
  const [todaySessions, deferredToday, yesterdaySessions] = await Promise.all([
    db.dailySession.findMany({
      where: { studentId: { in: studentIds }, date: d },
      select: {
        studentId: true, hifzFromSurah: true, hifzFromAyah: true,
        hifzToSurah: true, hifzToAyah: true, hifzAttempts: true,
        hifzMastered: true, tarseekhDone: true, murajaahDone: true, murajaahCount: true,
      },
    }),
    deferredStudentIdsForDate(studentIds, d, db),
    db.dailySession.findMany({
      where: { studentId: { in: studentIds }, date: { lt: d }, hifzFromSurah: { not: null } },
      orderBy: { date: "desc" },
      select: {
        studentId: true, hifzFromSurah: true, hifzFromAyah: true,
        hifzToSurah: true, hifzToAyah: true, hifzMastered: true,
      },
    }),
  ]);

  // ٣. خرائط بحثٍ سريع من النتائج المجمَّعة
  const sessionByStudent = new Map(todaySessions.map((s) => [s.studentId, s]));
  const yesterdayByStudent = new Map<string, BoardStudent["yesterday"]>();
  for (const ys of yesterdaySessions) {
    if (!yesterdayByStudent.has(ys.studentId) && ys.hifzFromSurah != null) {
      yesterdayByStudent.set(ys.studentId, {
        fromSurah: ys.hifzFromSurah,
        fromAyah: ys.hifzFromAyah ?? 1,
        toSurah: ys.hifzToSurah ?? ys.hifzFromSurah,
        toAyah: ys.hifzToAyah ?? (ys.hifzFromAyah ?? 1),
        mastered: ys.hifzMastered === true,
      });
    }
  }

  // ٤. معالجةٌ متوازية لكل طالب (لا serial for-await)
  const students: BoardStudent[] = await Promise.all(
    roster.map(async (s) => {
      const position = await getStudentPosition(s.id, db);
      const isMaraqi = position.program === ProgramKey.MARAQI;
      const rawRow = sessionByStudent.get(s.id);
      const row: SessionToday | null = rawRow
        ? {
            hifzFromSurah: rawRow.hifzFromSurah, hifzFromAyah: rawRow.hifzFromAyah,
            hifzToSurah: rawRow.hifzToSurah, hifzToAyah: rawRow.hifzToAyah,
            hifzAttempts: rawRow.hifzAttempts, hifzMastered: rawRow.hifzMastered,
            tarseekhDone: rawRow.tarseekhDone, murajaahDone: rawRow.murajaahDone,
            murajaahCount: rawRow.murajaahCount,
          }
        : null;
      const [consolidation, weeklyReview, hifzGate] = await Promise.all([
        isMaraqi ? getConsolidation(s.id, db) : Promise.resolve(null),
        isMaraqi ? getWeeklyReview(s.id, date, db) : Promise.resolve(null),
        isMaraqi ? getHifzGate(s.id, date, db) : Promise.resolve(null),
      ]);
      const v: SessionView = {
        student: { id: s.id, name: s.name },
        program: position.program,
        position,
        session: row,
        consolidation,
        weeklyReview,
        hifzGate,
      };
      return {
        studentId: s.id,
        name: s.name,
        program: position.program,
        started: position.started,
        stageLabel: position.current?.label ?? null,
        hizb: position.current?.hizb ?? null,
        yesterday: yesterdayByStudent.get(s.id) ?? null,
        todayHifzDone: row?.hifzFromSurah != null,
        tarseekhDone: row?.tarseekhDone ?? null,
        deferredToday: deferredToday.has(s.id),
        required: consolidation
          ? { tarseekhCount: consolidation.tarseekh.segments.length, khums: consolidation.review.khums }
          : null,
        weeklyPercent: (weeklyReview?.required ?? 0) > 0
          ? (Number.isFinite(weeklyReview!.percent) ? weeklyReview!.percent : 0)
          : null,
        weeklyComplete: weeklyReview?.complete ?? false,
        mustRepeat: hifzGate?.mustRepeat ?? false,
        nextStep: suggestNextStep(v, t),
      };
    }),
  );

  return { circle, students };
}
