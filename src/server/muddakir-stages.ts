import { randomUUID } from "node:crypto";

import {
  CertificateTemplate,
  MuddakirErrorSource,
  MuddakirFaceState,
  MuddakirMode,
  MuddakirPhase,
  MuddakirRecitationKind,
  Role,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { isWhole, makkahDayDate, remainingFaces, stageSequence, toRanges, type FaceRange } from "@/lib/muddakir";

import { emitEvent } from "./events";
import { getWardView, recordTathbitFinal } from "./muddakir-ward";
import { isExaminerCapable } from "./muddakir-staff";
import { assertCanExamine, canExamine } from "./examiner-eligibility";
import { examinerErrors, type RecitationErrorInput } from "./mushaf-mark-store";
import { verr, aerr } from "./errors";
import { enrolledHafizIds, muddakirProgramId } from "./muddakir-profile";
import { dateVal } from "./muddakir-day";
import { latestPositionChange, loadStages } from "./muddakir-order";

// ═══════════════ المُدَّكِر — ختام المرحلة والسرد والتخرّج (المرحلة ٧، §١/§٢/§٧) ═══════════════
//
// اكتمال المرحلة: حين تُحفظ كل أوجه المرحلة (حدود deriveStages بالصفحات، §١) يظهر «جاهزٌ لسرد
// المرحلة». السرد: مختبِرٌ (RECITER يعيّنه المدير) يسجّل النتيجة ومواضع الأخطاء (تدخل علاج الأخطاء
// بمصدر EXAMINER). الاجتياز: شهادة المرحلة (MUDDAKIR_STAGE) وانتقال currentStageId، ونقاط
// MUDDAKIR_STAGE_COMPLETE تُضاف لدفعة تأكيد الأسبوع (لا منح فوريّ). عدم الاجتياز: يبقى ويعالج ثم
// يُعاد السرد. بعد المرحلة السادسة: سردٌ ختاميّ (FINAL) ثمّ شهادة البرنامج (MUDDAKIR_KHATM).

type Db = PrismaClient | Prisma.TransactionClient;

const MANAGE_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];
const LAST_STAGE = 6; // ستّ مراحل (§١) — حدٌّ أعلى للانتقال

function isManager(roles: readonly Role[]): boolean {
  return roles.some((r) => MANAGE_ROLES.includes(r));
}

// ── حالة ختام المرحلة لحافظ ──

export interface StageProgress {
  stage: number;          // المرحلة الحاليّة (١..٦)
  startPage: number;
  endPage: number;
  memorized: number;      // أوجهٌ حُفظت من المرحلة (state ≠ NEW)
  total: number;          // أوجه المرحلة كلّها
  ready: boolean;         // كل أوجه المرحلة حُفظت ⟵ جاهزٌ لسرد المرحلة
  mode: MuddakirMode;
  awaitingFinal: boolean; // اجتاز آخر مراحله ⟵ جاهزٌ للسرد الختاميّ
  graduated: boolean;     // اجتاز السرد الختاميّ ⟵ شهادة البرنامج
  nextStage: number | null; // التالية في مساره — null في آخر مراحله
  left: FaceRange[];      // ما بقي من المرحلة، بترتيب مجيئه
}

async function stagePassed(db: Db, studentId: string, stage: number): Promise<boolean> {
  const r = await db.muddakirRecitation.findFirst({ where: { studentId, kind: MuddakirRecitationKind.STAGE, stage, passed: true }, select: { id: true } });
  return r != null;
}
async function finalPassed(db: Db, studentId: string): Promise<boolean> {
  const r = await db.muddakirRecitation.findFirst({ where: { studentId, kind: MuddakirRecitationKind.FINAL, passed: true }, select: { id: true } });
  return r != null;
}

/** حالة ختام المرحلة الحاليّة لحافظ (§١): الحدود، كم حُفظ، وهل جاهزٌ للسرد/الختاميّ/متخرّج. */
export async function getStageProgress(studentId: string, db: PrismaClient = prisma): Promise<StageProgress> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  const programId = await muddakirProgramId(db);
  const stages = await loadStages(db, programId);
  let stage = Math.min(LAST_STAGE, Math.max(1, Number(profile.currentStageId ?? "1") || 1));
  const change = await latestPositionChange(db, studentId);
  // المراحل بترتيب سردها. ومن اختار المدير بدايته قد تعود إليه مرحلةٌ سابقة بقي فيها ناقص.
  const plain = stageSequence(stages, profile.fromNas).map((b) => b.stage);
  const seq = change?.stages?.includes(stage) ? change.stages : plain;
  const last = seq[seq.length - 1];
  const done = new Set((await db.muddakirFace.findMany({ where: { studentId, state: { not: MuddakirFaceState.NEW } }, select: { page: true } })).map((f) => f.page));
  const closed = async (n: number) => isWhole(stages[n - 1], done) && (await stagePassed(db, studentId, n));
  const after = (n: number): number => seq[seq.indexOf(n) + 1];
  // أُرجع إلى مرحلةٍ اجتازها ثمّ أعاد حفظها: لا سردَ جديداً لها، فينتقل إلى ما بعدها.
  while (stage !== last && (await closed(stage))) stage = after(stage);
  const s = stages[stage - 1];
  const total = s.endPage - s.startPage + 1;
  const left = remainingFaces(stages, profile.fromNas, done, change?.start ?? null).filter((p) => p >= s.startPage && p <= s.endPage);
  const memorized = total - left.length;
  let nextStage = stage === last ? null : after(stage);
  while (nextStage !== null && nextStage !== last && (await closed(nextStage))) nextStage = after(nextStage);
  // وجهٌ أُرجع ولم يُعَد حفظه بعد: لا سردَ ختاميّاً قبله.
  const returned = await db.muddakirFace.count({ where: { studentId, state: MuddakirFaceState.NEW, OR: [{ firstMemorizedOn: { not: null } }, { reviewEnteredOn: { not: null } }] } });
  const lastPassed = await stagePassed(db, studentId, last) && (!change?.stages || (stage === last && left.length === 0));
  const graduated = await finalPassed(db, studentId);
  const ready = memorized >= total && !(await stagePassed(db, studentId, stage));
  return {
    stage, startPage: s.startPage, endPage: s.endPage, memorized, total,
    ready, mode: profile.mode, nextStage, left: toRanges(left),
    awaitingFinal: lastPassed && !graduated && returned === 0,
    graduated,
  };
}

// ── تسجيل السرد (المختبِر) ──

export type { RecitationErrorInput };
export interface RecordRecitationArgs {
  examinerUserId: string;
  studentId: string;
  passed: boolean;
  errors?: RecitationErrorInput[];
}
export interface RecordRecitationResult {
  recitationId: string;
  kind: MuddakirRecitationKind;
  stage: number;
  passed: boolean;
  certificateId: string | null;
  nextStage: number | null; // المرحلة التالية إن انتقل، أو null
  graduated: boolean;
}

/** يتحقّق أنّ الفاعل مختبِرٌ مؤهّل (RECITER، أو مختبِرُ مدّكرٍ مُسنَد، أو مديرٌ) وليس معلّمَ الحافظ ولا عريفَ حلقته. */
async function assertExaminer(db: Db, examinerUserId: string, studentId: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: examinerUserId }, select: { id: true } });
  if (!user) throw aerr("userNotFound");
  if (!(await isExaminerCapable(db, examinerUserId))) throw aerr("recitationByExaminerReciter");
  await assertCanExamine({ examinerUserId, studentId }, db as PrismaClient);
}

async function recordExaminerErrors(db: Db, studentId: string, examinerUserId: string, errors: RecitationErrorInput[], today: string): Promise<void> {
  for (const e of await examinerErrors(db, studentId, examinerUserId, errors, today)) {
    if (!Number.isInteger(e.page) || !Number.isInteger(e.lineNo)) throw verr("invalidPosition");
    const line = await db.mushafLine.findUnique({ where: { page_lineNo: { page: e.page, lineNo: e.lineNo } }, select: { page: true } });
    if (!line) throw verr("mushafPositionNotFound");
    const exists = await db.muddakirError.findFirst({ where: { studentId, page: e.page, lineNo: e.lineNo, resolvedAt: null }, select: { id: true } });
    if (!exists) {
      await db.muddakirError.create({ data: { studentId, page: e.page, lineNo: e.lineNo, source: MuddakirErrorSource.EXAMINER, openedOn: dateVal(today), recordedById: examinerUserId } });
    }
  }
}

/**
 * يسجّل المختبِر نتيجة السرد (§٧): يحدّد نوعه (سرد المرحلة الحاليّة، أو الختاميّ إن اجتاز السادسة).
 * الأخطاء تدخل علاج الأخطاء بمصدر EXAMINER. الاجتياز يُصدِر الشهادة وينقل المرحلة (لا منح نقاطٍ
 * فوريّ — MUDDAKIR_STAGE_COMPLETE يدخل دفعة تأكيد الأسبوع). عدم الاجتياز: يبقى ويعالج.
 */
export async function recordStageRecitation(args: RecordRecitationArgs, db: PrismaClient = prisma, now: Date = new Date()): Promise<RecordRecitationResult> {
  await assertExaminer(db, args.examinerUserId, args.studentId);
  const progress = await getStageProgress(args.studentId, db);
  const today = makkahDayDate(now);
  const errors = args.errors ?? [];

  const kind = progress.awaitingFinal ? MuddakirRecitationKind.FINAL : MuddakirRecitationKind.STAGE;
  if (progress.graduated) throw verr("hafizAlreadyGraduated");
  if (kind === MuddakirRecitationKind.STAGE) {
    if (args.passed && !progress.ready) throw verr("stageFacesNotAllMemorized");
    if (await stagePassed(db, args.studentId, progress.stage)) throw verr("stageAlreadyPassed");
  }

  return db.$transaction(async (tx) => {
    // مواضع الأخطاء ← علاج الأخطاء (مصدر EXAMINER) — في الحالين (اجتاز أو لم يجتز).
    await recordExaminerErrors(tx, args.studentId, args.examinerUserId, errors, today);

    let certificateId: string | null = null;
    let nextStage: number | null = null;
    let graduated = false;

    if (args.passed) {
      const template = kind === MuddakirRecitationKind.FINAL ? CertificateTemplate.MUDDAKIR_KHATM : CertificateTemplate.MUDDAKIR_STAGE;
      const cert = await tx.certificate.create({
        data: { studentId: args.studentId, template, verifyToken: randomUUID(), stageId: String(progress.stage) },
        select: { id: true },
      });
      certificateId = cert.id;
      if (kind === MuddakirRecitationKind.STAGE && progress.nextStage !== null) {
        nextStage = progress.nextStage;
        await tx.muddakirProfile.update({ where: { studentId: args.studentId }, data: { currentStageId: String(nextStage) } });
      }
      if (kind === MuddakirRecitationKind.FINAL) {
        graduated = true;
        // التخرّج من الحفظ ⟵ الدخول في طور التثبيت من الدرجة ١ (§١٢).
        await tx.muddakirProfile.update({
          where: { studentId: args.studentId },
          data: { phase: MuddakirPhase.TATHBIT, tathbitDegree: 1, khatmaInDegree: 0, wardsCompleted: 0 },
        });
      }
    }

    const rec = await tx.muddakirRecitation.create({
      data: { studentId: args.studentId, kind, stage: progress.stage, passed: args.passed, examinerId: args.examinerUserId, certificateId, recitedOn: dateVal(today) },
      select: { id: true },
    });

    await emitEvent(tx, {
      type: args.passed ? (graduated ? "MUDDAKIR_GRADUATED" : "MUDDAKIR_STAGE_PASSED") : "MUDDAKIR_RECITATION_FAILED",
      subjectType: "Student",
      subjectId: args.studentId,
      actorId: args.examinerUserId,
      payload: { recitationId: rec.id, kind, stage: progress.stage, certificateId, errors: errors.filter((e) => e.kind !== "HESITATION").length },
    });

    return { recitationId: rec.id, kind, stage: progress.stage, passed: args.passed, certificateId, nextStage, graduated };
  });
}

// ── الوقوف عند مرحلة (REVIEW_ONLY) والعودة (ACTIVE) ──

/** المدير أو مشرف الحافظ يحوّل وضعه بين ACTIVE وREVIEW_ONLY (§١ الوقوف عند مرحلة). */
export async function setStageMode(args: { actorUserId: string; studentId: string; mode: MuddakirMode }, db: PrismaClient = prisma): Promise<{ mode: MuddakirMode }> {
  const actor = await db.user.findUnique({ where: { id: args.actorUserId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!isManager(actor.roles)) {
    if (!actor.roles.includes(Role.ARIF)) throw aerr("notAuthorizedGeneric");
    const link = await db.muddakirSupervision.findFirst({ where: { supervisorId: args.actorUserId, studentId: args.studentId, endedAt: null }, select: { id: true } });
    if (!link) throw aerr("notSupervisingThisHafiz");
  }
  if (args.mode !== MuddakirMode.ACTIVE && args.mode !== MuddakirMode.REVIEW_ONLY) throw verr("unknownMode");
  await db.muddakirProfile.update({ where: { studentId: args.studentId }, data: { mode: args.mode } });
  await emitEvent(db, { type: "MUDDAKIR_MODE_CHANGED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorUserId, payload: { mode: args.mode } });
  return { mode: args.mode };
}

// ── قائمة المرشّحين للسرد (لشاشة المختبِر) ──

export interface RecitationCandidate { studentId: string; name: string; stage: number; kind: MuddakirRecitationKind }

/** الحفّاظ الجاهزون لسردٍ (مرحلةٍ، أو ختاميّ للحفظ، أو ختاميّ للتثبيت) ممّن يجوز لهذا المختبِر اختبارهم. */
export async function listRecitationCandidates(examinerUserId: string, db: PrismaClient = prisma): Promise<RecitationCandidate[]> {
  const examiner = await db.user.findUnique({ where: { id: examinerUserId }, select: { id: true } });
  if (!examiner || !(await isExaminerCapable(db, examinerUserId))) throw aerr("screenForExaminer");
  const profiles = await db.muddakirProfile.findMany({ where: { studentId: { in: [...(await enrolledHafizIds(db))] } }, select: { studentId: true, phase: true } });
  const out: Omit<RecitationCandidate, "name">[] = [];
  for (const p of profiles) {
    let kind: MuddakirRecitationKind | null = null;
    let stage = 0;
    if (p.phase === "TATHBIT") {
      // جاهزٌ للسرد الختاميّ للتثبيت = أتمّ الدرجة العاشرة ولم يُجتَز سردُه الختاميّ بعد.
      const v = await getWardView(p.studentId, db, new Date());
      if (!v.finishedLadder) continue;
      if (await db.muddakirRecitation.findFirst({ where: { studentId: p.studentId, kind: MuddakirRecitationKind.TATHBIT_FINAL, passed: true }, select: { id: true } })) continue;
      kind = MuddakirRecitationKind.TATHBIT_FINAL; stage = 10;
    } else {
      let progress: StageProgress;
      try { progress = await getStageProgress(p.studentId, db); } catch { continue; }
      if (progress.graduated) continue;
      kind = progress.awaitingFinal ? MuddakirRecitationKind.FINAL : (progress.ready ? MuddakirRecitationKind.STAGE : null);
      stage = progress.stage;
    }
    if (!kind) continue;
    if (!(await canExamine({ examinerUserId, studentId: p.studentId }, db))) continue;
    out.push({ studentId: p.studentId, kind, stage });
  }
  const names = await db.student.findMany({ where: { id: { in: out.map((o) => o.studentId) } }, select: { id: true, user: { select: { nameAsInId: true } } } });
  const nameBy = new Map(names.map((n) => [n.id, n.user.nameAsInId]));
  return out.map((o) => ({ ...o, name: nameBy.get(o.studentId) ?? "—" })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** يوزّع تسجيل السرد بحسب طور الحافظ: التثبيت المنتهي ⟵ السرد الختاميّ للتثبيت؛ وإلّا سرد الحفظ. */
export async function recordRecitation(
  args: { examinerUserId: string; studentId: string; passed: boolean; errors?: RecitationErrorInput[] },
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<{ tathbitFinal: boolean; passed: boolean; recitationId: string }> {
  const prof = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId }, select: { phase: true } });
  if (prof?.phase === "TATHBIT") {
    const v = await getWardView(args.studentId, db, now);
    if (v.finishedLadder) {
      const r = await recordTathbitFinal(args, db, now);
      return { tathbitFinal: true, passed: r.passed, recitationId: r.recitationId };
    }
  }
  const r = await recordStageRecitation(args, db, now);
  return { tathbitFinal: false, passed: r.passed, recitationId: r.recitationId };
}

// ── تعيين المرحلة الابتدائيّة للحفّاظ القدامى (§١، ج-١٥) ──

/**
 * يُعيَّن للحافظ القديم (حفظ قبل المُدَّكِر) مرحلته الابتدائيّة بعد إلحاقه مباشرةً، قبل بدء أيّ جلسة.
 * الشرط: لا سجلّات يومٍ — الحافظ لم يبدأ بعد في المنصّة.
 */
export async function setHafizStartStage(
  args: { studentId: string; stage: number; actorId: string },
  db: PrismaClient = prisma,
): Promise<void> {
  if (!Number.isInteger(args.stage) || args.stage < 1 || args.stage > LAST_STAGE)
    throw verr("invalidStartStage");
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  const hasStarted = await db.muddakirDay.count({ where: { studentId: args.studentId } });
  if (hasStarted > 0) throw verr("hafizAlreadyStarted");
  await db.muddakirProfile.update({
    where: { studentId: args.studentId },
    data: { currentStageId: String(args.stage) },
  });
  await db.auditLog.create({
    data: {
      action: "BOOTSTRAP_STAGE",
      entity: "MuddakirProfile",
      entityId: args.studentId,
      actorId: args.actorId,
      label: String(args.stage),
    },
  });
}
