import {
  AutoEventType,
  ProgramKey,
  ProgressState,
  StageKind,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/muddakir";

import { assertCanExamine, canExamine } from "./examiner-eligibility";
import { assertTeachesStudent } from "./daily-session";
import { grantAuto } from "./economy";
import { autoTransitionSubStage } from "./promotion";
import { gradeHizbHarvest } from "./hasad-grading";
import { facePagesInRange } from "./mushaf";
import { addMarks, readPos } from "./mushaf-mark-store";
import { emitEvent } from "./events";
import { verr } from "./errors";
import { applyRestart, resolveRestartStart } from "./hasad-restart";
import type { HasadDecisionKey, HasadKind, RestartFrom } from "@/lib/hasad-rating";

// ═══════════════ الحصاد (م٤ج + الحكم ٧ — DESIGN §٨٫٧–٨٫٩) ═══════════════
//
// المعلم يُعلن الجاهزية؛ والمُسمِّع (ليس معلمه — قاعدة مطلقة م١) يسجّل الحصاد: أخطاءً عند
// آياتٍ بعينها وتردّداتٍ منسوبةً للأوجه؛ والخادم يقدّر المرتبة بالمحرّك النقيّ (hasad-grading،
// الحكم ٧): عدٌّ تراكميٌّ على الحزب + مراتب (تميّز/اجتياز/رسوب)، والتردّد ٣/وجه = خطأ.

// أخطاء القراءة تُسجَّل بصفحتها (= وجهها) ونوعها، وعند آيةٍ بعينها (تغذّي تقرير المعلّم/الحكم ٥).
export interface HasadErrorInput {
  pageNo: number; // = رقم الوجه (صفحة مصحف المدينة)
  errorType: "WORD" | "LETTER" | "FORGOTTEN_AYAH";
  surah?: number;
  ayah?: number;
  word?: number; // موضعه على المصحف إن ظُلِّل (0 = الآية كلّها)
}

/** تردّدٌ منسوبٌ لوجهٍ (صفحة). */
export interface HasadHesitationInput {
  faceNo: number;
  surah?: number; // موضعه على المصحف إن ظُلِّل
  ayah?: number;
  word?: number;
}

/** القرار الإلزاميّ بعد الحصاد (§١٤). */
export interface HasadDecisionInput {
  decision: HasadDecisionKey;
  restartFrom?: RestartFrom; // مع RESTART
}

/** يقرأ القرار من جسم الطلب، ويرفض غيابه أو نقصه أو خياراً لا يصلح لهذا الوضع. */
export function parseDecision(b: { decision?: unknown; restartFrom?: unknown }, allowed: readonly RestartFrom[]): HasadDecisionInput {
  if (b.decision === "CONTINUE") return { decision: "CONTINUE" };
  if (b.decision !== "RESTART") throw verr("hasadDecisionRequired");
  const restartFrom = allowed.find((r) => r === b.restartFrom);
  if (!restartFrom) throw verr("hasadRestartFromRequired");
  return { decision: "RESTART", restartFrom };
}

/** يقرأ الأخطاء والتردّدات من جسم الطلب. كلّ خطأٍ بآيته (MARAQI_RULES «شاشة الحصاد»). */
export function parseFindings(b: { errors?: unknown; hesitations?: unknown }): { errors: HasadErrorInput[]; hesitations: HasadHesitationInput[] } {
  if (!Array.isArray(b.errors)) throw verr("hasadErrorsListRequired");
  const errors = (b.errors as Partial<HasadErrorInput>[]).map((e) => {
    if (typeof e?.pageNo !== "number" || typeof e.errorType !== "string") throw verr("invalidErrorNeedsPageType");
    if (!Number.isInteger(e.surah) || !Number.isInteger(e.ayah)) throw verr("hasadErrorNeedsAyah");
    return { pageNo: e.pageNo, errorType: e.errorType, surah: e.surah, ayah: e.ayah, word: e.word };
  });
  const hesitations = (Array.isArray(b.hesitations) ? (b.hesitations as Partial<HasadHesitationInput>[]) : []).map((h) => {
    if (typeof h?.faceNo !== "number") throw verr("invalidHesitationNeedsFace");
    return h.surah === undefined ? { faceNo: h.faceNo } : { faceNo: h.faceNo, ...readPos(h) };
  });
  return { errors, hesitations };
}

function validateFindings(errors: HasadErrorInput[], hesitations: HasadHesitationInput[]): void {
  if (!Array.isArray(errors)) throw verr("hasadErrorsListRequired");
  for (const e of errors) {
    if (!Number.isInteger(e.pageNo) || e.pageNo < 1) throw verr("hasadInvalidPageNo");
    if (!["WORD", "LETTER", "FORGOTTEN_AYAH"].includes(e.errorType)) {
      throw verr("hasadUnknownErrorType");
    }
  }
  for (const h of hesitations) {
    if (!Number.isInteger(h.faceNo) || h.faceNo < 1) throw verr("hasadInvalidFaceNo");
  }
}

function pointLE(s1: number, a1: number, s2: number, a2: number): boolean {
  return s1 < s2 || (s1 === s2 && a1 <= a2);
}

// ═══════════════ نطاق حصاد المرحلة الفرعية (§٨٫٧) ═══════════════

async function requireMaraqiSubStage(db: PrismaClient, stageId: string) {
  const stage = await db.stage.findUnique({
    where: { id: stageId },
    select: {
      id: true, kind: true, parentId: true, hizbNumber: true,
      fromSurah: true, fromAyah: true, toSurah: true, toAyah: true,
      program: { select: { key: true } },
    },
  });
  if (!stage) throw verr("stageNotFound");
  if (stage.kind !== StageKind.SUB_STAGE || stage.program.key !== ProgramKey.MARAQI) {
    throw verr("hasadSubStageMaraqiOnly");
  }
  if (stage.fromSurah == null || stage.fromAyah == null || stage.toSurah == null || stage.toAyah == null) {
    throw verr("hasadSubStageBoundsMissing");
  }
  return stage;
}

export interface HarvestRange {
  fromSurah: number;
  fromAyah: number;
  toSurah: number;
  toAyah: number;
}

/**
 * نطاق حصاد المرحلة الفرعية (§٨٫٧): **من أول المرحلة الأصلية الحالية إلى هذا الحزب** —
 * لا من أول البرنامج. عمليًّا (مراقي تنازليّ): من بداية الحزب الحاليّ إلى أعلى موضعٍ في
 * مرحلته الأصلية (أول ما حُفظ فيها). فلا يمتدّ المسرود إلى مراحل أصلية سابقة.
 */
export async function subStageHarvestRange(
  stageId: string,
  db: PrismaClient = prisma,
): Promise<HarvestRange> {
  const sub = await requireMaraqiSubStage(db, stageId);
  if (!sub.parentId) throw verr("hasadSubStageNoParent");

  const siblings = await db.stage.findMany({
    where: { parentId: sub.parentId, kind: StageKind.SUB_STAGE },
    select: { toSurah: true, toAyah: true },
  });
  // أعلى موضعٍ في المرحلة الأصلية (نهاية أول ما حُفظ فيها).
  let endS = sub.toSurah as number, endA = sub.toAyah as number;
  for (const s of siblings) {
    if (s.toSurah != null && s.toAyah != null && pointLE(endS, endA, s.toSurah, s.toAyah)) {
      endS = s.toSurah; endA = s.toAyah;
    }
  }
  return {
    fromSurah: sub.fromSurah as number,
    fromAyah: sub.fromAyah as number,
    toSurah: endS,
    toAyah: endA,
  };
}

// ═══════════════ إعلان الجاهزية (المعلم) ═══════════════

/**
 * المعلم يعلن جاهزية طالبه لحصاد مرحلته الفرعية (§٨٫٩). يُسجَّل على StageProgress
 * (readyDeclaredAt + AWAITING_HASAD). لا يعلنها إلا معلمه (يُتحقَّق في الخادم).
 */
export async function declareHasadReadiness(
  args: { studentId: string; stageId: string; teacherId: string },
  db: PrismaClient = prisma,
): Promise<void> {
  await assertTeachesStudent(args.teacherId, args.studentId, db);
  await requireMaraqiSubStage(db, args.stageId);
  await db.$transaction(async (tx) => {
    await tx.stageProgress.upsert({
      where: { studentId_stageId: { studentId: args.studentId, stageId: args.stageId } },
      update: { state: ProgressState.AWAITING_HASAD, readyDeclaredAt: new Date() },
      create: {
        student: { connect: { id: args.studentId } },
        stage: { connect: { id: args.stageId } },
        state: ProgressState.AWAITING_HASAD,
        startedAt: new Date(),
        readyDeclaredAt: new Date(),
      },
    });
    await emitEvent(tx, {
      type: "HASAD_READINESS_DECLARED",
      subjectType: "Stage",
      subjectId: args.stageId,
      actorId: args.teacherId,
      payload: { studentId: args.studentId },
    });
  });
}

// ═══════════════ تسجيل الحصاد (المُسمِّع — ليس معلمه) ═══════════════

export interface RecordHasadArgs {
  studentId: string;
  stageId: string;
  reciterId: string; // المُسمِّع — ليس معلمه (م١، يُتحقَّق في الخادم)
  errors: HasadErrorInput[];
  hesitations?: HasadHesitationInput[]; // التردّد المنسوب للأوجه (الحكم ٧)
  decision?: HasadDecisionInput; // إلزاميٌّ في المسار (§١٤)
}

export interface HasadOutcome {
  hasadId: string;
  rank: "EXCELLENT" | "PASS" | "FAIL"; // تميّز/اجتياز/رسوب
  totalErrors: number; // التراكميّ على الحزب = المباشر + الناتج عن التردّد
  directErrors: number;
  hesitationErrors: number;
  attemptNo: number;
}

/**
 * المُسمِّع يسجّل الحصاد (أخطاءً عند آياتٍ وتردّداتٍ للأوجه)، فتُقدَّر المرتبة بالمحرّك النقيّ
 * (الحكم ٧): عدٌّ تراكميٌّ على الحزب + مراتب، والتردّد ٣/وجه = خطأ. **قاعدة مطلقة:** المُسمِّع
 * ليس معلم الطالب (م١)، وتُشترط جاهزيةٌ معلَنة (AWAITING_HASAD). ينتقل الحزب تلقائيًّا عند
 * النجاح (تميّز/اجتياز — الحكم ٧)؛ الرسوب لا ينقل (أثره — الترميم — مؤجَّل). وقرار «يبدأ من
 * البداية» (§١٤) لا ينقل أيضاً، ويُرجع الطالب إلى نقطة البداية.
 */
export async function recordHasad(
  args: RecordHasadArgs,
  db: PrismaClient = prisma,
): Promise<HasadOutcome> {
  // القاعدة المطلقة أولًا.
  await assertCanExamine({ examinerUserId: args.reciterId, studentId: args.studentId }, db);

  await requireMaraqiSubStage(db, args.stageId);
  const progress = await db.stageProgress.findUnique({
    where: { studentId_stageId: { studentId: args.studentId, stageId: args.stageId } },
    select: { state: true },
  });
  if (progress?.state !== ProgressState.AWAITING_HASAD) {
    throw verr("hasadReadinessNotDeclared");
  }
  const hesitations = args.hesitations ?? [];
  validateFindings(args.errors, hesitations);

  const range = await subStageHarvestRange(args.stageId, db);
  // تحقّقٌ إلزاميّ (الحكم ٧): كل تردّدٍ يجب أن يقع في وجهٍ ينتمي فعلًا لنطاق الحصاد
  // (عبر MushafFace) — يحمي صحّة عدّاد التردّد من أرقام أوجهٍ عشوائيّة.
  if (hesitations.length > 0) {
    const validFaces = await facePagesInRange(range, db);
    for (const h of hesitations) {
      if (!validFaces.has(h.faceNo)) {
        throw verr("hasadFaceOutOfRange");
      }
    }
  }
  const grade = gradeHizbHarvest({
    errors: args.errors.map((e) => ({ faceNo: e.pageNo, surah: e.surah, ayah: e.ayah, errorType: e.errorType })),
    hesitations: hesitations.map((h) => ({ faceNo: h.faceNo })),
  });
  const restartFrom = args.decision?.decision === "RESTART" ? args.decision.restartFrom : undefined;
  const start = restartFrom
    ? await resolveRestartStart({ studentId: args.studentId, from: restartFrom, stageId: args.stageId, errors: args.errors }, db)
    : null;

  const { hasadId, attemptNo } = await db.$transaction(async (tx) => {
    const saved = await saveHasad(tx, {
      studentId: args.studentId, stageId: args.stageId, reciterId: args.reciterId, kind: "AUTO",
      range, rank: grade.rank, totalErrors: grade.totalErrors, errors: args.errors, hesitations, decision: args.decision,
    });
    // منح تلقائيّ لإتمام الحصاد اليوميّ (م٦أ-٢) — المرجع = سجلّ الحصاد، فلكلّ حصادٍ منحٌ واحد.
    await grantAuto(tx, AutoEventType.DAILY_HARVEST, args.studentId, saved.hasadId);
    if (restartFrom && start) {
      await applyRestart(tx, { studentId: args.studentId, actorId: args.reciterId, from: restartFrom, start });
    } else if (grade.rank !== "FAIL") {
      // انتقال الحزب التلقائيّ بعد نجاحه (تميّز/اجتياز — الحكم ٧) بلا اعتماد. الرسوب لا ينقل.
      await autoTransitionSubStage(tx, {
        studentId: args.studentId,
        stageId: args.stageId,
        actorId: args.reciterId,
      });
    }
    return saved;
  });

  return {
    hasadId,
    rank: grade.rank,
    totalErrors: grade.totalErrors,
    directErrors: grade.directErrors,
    hesitationErrors: grade.hesitationErrors,
    attemptNo,
  };
}

export interface SaveHasadArgs {
  studentId: string;
  stageId: string;
  reciterId: string;
  kind: HasadKind;
  range: HarvestRange;
  rank: "EXCELLENT" | "PASS" | "FAIL";
  totalErrors: number;
  errors: HasadErrorInput[];
  hesitations: HasadHesitationInput[];
  decision?: HasadDecisionInput;
  lotId?: string; // حصاد القرعة
}

/** يكتب سجلّ الحصاد بأخطائه وتردّداته وقراره وحدثه. مشتركٌ بين الأوضاع الثلاثة. */
export async function saveHasad(tx: Prisma.TransactionClient, a: SaveHasadArgs): Promise<{ hasadId: string; attemptNo: number }> {
  const attemptNo = (await tx.hasad.count({ where: { studentId: a.studentId, stageId: a.stageId } })) + 1;
  const hasad = await tx.hasad.create({
    data: {
      studentId: a.studentId,
      stageId: a.stageId,
      reciterId: a.reciterId,
      conductedAt: new Date(),
      ...a.range,
      result: a.rank,
      attemptNo,
      decision: a.decision?.decision,
      restartFrom: a.decision?.restartFrom,
      pageErrors: { create: a.errors.map((e) => ({ pageNo: e.pageNo, errorType: e.errorType, surah: e.surah, ayah: e.ayah })) },
    },
    select: { id: true },
  });
  if (a.hesitations.length > 0) {
    await tx.hasadHesitation.createMany({ data: a.hesitations.map((h) => ({ hasadId: hasad.id, faceNo: h.faceNo })) });
  }
  await addMarks(tx, {
    studentId: a.studentId, source: "HASAD", refId: hasad.id, date: makkahDayDate(new Date()), recordedBy: a.reciterId,
    marks: [
      ...a.errors.filter((e) => e.surah && e.ayah).map((e) => ({ ...readPos(e), kind: "ERROR" as const })),
      ...a.hesitations.filter((h) => h.surah).map((h) => ({ ...readPos(h), kind: "HESITATION" as const })),
    ],
  });
  await emitEvent(tx, {
    type: "HASAD_RECORDED",
    subjectType: "Student",
    subjectId: a.studentId,
    actorId: a.reciterId,
    payload: {
      stageId: a.stageId, rank: a.rank, totalErrors: a.totalErrors, attemptNo, kind: a.kind, hasadId: hasad.id,
      ...(a.decision ?? {}), ...(a.lotId ? { lotId: a.lotId } : {}),
    },
  });
  return { hasadId: hasad.id, attemptNo };
}

// ═══════════════ القائمة للمُسمِّع ═══════════════

export interface ReadyStudent {
  studentId: string;
  name: string;
  stageId: string;
  stageLabel: string;
  hizb: number | null;
  readyAt: string; // يومُ الاستحقاق
}

/**
 * الطلاب الذين أُعلنت جاهزيتهم للحصاد، ممّن **يجوز لهذا المُسمِّع** حصادهم (ليس معلمهم).
 * فارغٌ بأمان. (محرّك الإسناد الكامل بقيوده الخمسة مؤجَّل — هنا ترشيحٌ بالقاعدة المطلقة.)
 */
export async function listReadyForHasad(
  reciterId: string,
  db: PrismaClient = prisma,
): Promise<ReadyStudent[]> {
  const rows = await db.stageProgress.findMany({
    where: {
      state: ProgressState.AWAITING_HASAD,
      readyDeclaredAt: { not: null },
      stage: { kind: StageKind.SUB_STAGE, program: { key: ProgramKey.MARAQI } },
    },
    select: {
      studentId: true, readyDeclaredAt: true,
      stage: { select: { id: true, nameAr: true, hizbNumber: true } },
      student: { select: { user: { select: { nameAsInId: true } } } },
    },
  });
  const out: ReadyStudent[] = [];
  for (const r of rows) {
    if (await canExamine({ examinerUserId: reciterId, studentId: r.studentId }, db)) {
      out.push({
        studentId: r.studentId,
        name: r.student.user.nameAsInId,
        stageId: r.stage.id,
        stageLabel: r.stage.nameAr,
        hizb: r.stage.hizbNumber,
        readyAt: r.readyDeclaredAt!.toISOString(),
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

// ═══════════════ أوجه الحزب للشاشة (الحكم ٧، المرحلة ٥) ═══════════════

export interface HizbFaces {
  stageId: string;
  hizbNumber: number | null;
  stageLabel: string;
  pages: number[]; // أوجه الحزب (صفحات) مرتّبةً تصاعديًّا — يتنقّل بينها المُختبِر
}

/**
 * أوجه المرحلة الفرعية (الحزب) للعرض في شاشة الحصاد: صفحات MushafFace المتقاطعة مع حدود
 * الحزب، مرتّبةً. لمراقي فقط. (الصور والمضلّعات تُجلب لكل وجهٍ عبر /api/mushaf/faces.)
 */
export async function getHizbFaces(stageId: string, db: PrismaClient = prisma): Promise<HizbFaces> {
  const stage = await db.stage.findUnique({
    where: { id: stageId },
    select: {
      kind: true, nameAr: true, hizbNumber: true,
      fromSurah: true, fromAyah: true, toSurah: true, toAyah: true,
      program: { select: { key: true } },
    },
  });
  if (!stage || stage.kind !== StageKind.SUB_STAGE || stage.program.key !== ProgramKey.MARAQI) {
    throw verr("hasadHizbFacesMaraqiSubOnly");
  }
  if (stage.fromSurah == null || stage.fromAyah == null || stage.toSurah == null || stage.toAyah == null) {
    throw verr("hasadSubStageBoundsMissing");
  }
  const set = await facePagesInRange(
    { fromSurah: stage.fromSurah, fromAyah: stage.fromAyah, toSurah: stage.toSurah, toAyah: stage.toAyah },
    db,
  );
  return { stageId, hizbNumber: stage.hizbNumber, stageLabel: stage.nameAr, pages: [...set].sort((a, b) => a - b) };
}
