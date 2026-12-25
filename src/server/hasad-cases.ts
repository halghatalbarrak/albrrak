import {
  ApprovalKind, HasadAttemptStatus, HasadCaseStatus, HasadType, PointGrantSource, ProgressState, Role, StageExamStatus,
  type HasadCase, type Prisma, type PrismaClient,
} from "@prisma/client";

import { MAX_ATTEMPTS, type CaseKind } from "@/lib/hasad-rating";
import { makkahDayStart } from "@/lib/makkah-day";
import { makkahDayDate } from "@/lib/muddakir";
import { maraqiKeySpan, pointOfKey } from "@/lib/maraqi-order";
import { prisma } from "@/lib/prisma";
import { proposeInTx } from "./approval";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { assertCanExamine } from "./examiner-eligibility";
import { saveHasad } from "./hasad";
import type { HizbRank } from "./hasad-grading";
import { OPEN_STATUSES } from "./hasad-hold";
import { loadHizbs, loadScope, memorizedUpTo } from "./hasad-memorized";
import { applyRestart, PROGRAM_START } from "./hasad-restart";
import { gradeScope, hizbCountOf, sessionEnds, sessionsForHizbCount, type Bounds, type Findings, type FindingError, type FindingHesitation, type ScopeStep } from "./hasad-scope";
import { getHasadSettings } from "./hasad-settings";
import { loadMaraqiPhases, phaseForFrontier } from "./maraqi-phase";
import { payHasad } from "./points-hasad";
import { autoTransitionSubStage } from "./promotion";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";

// ═══════════════ استحقاق الحصاد ومحاولاته (الحكم ١٠) ═══════════════
//
// استحقاقٌ مفتوح = حفظٌ جديدٌ موقوف. المحاولة تُثبِّت نطاقها عند بدئها ويُحفظ تقدّمها وجهاً وجهاً.
// النجاح يفتح (والمرحلة بعد اعتماد الإدارة)، والرسوب يُبقي، والثالث يخصم ويعيد من الفاتحة.
// كلّ خطوةٍ تُقفل صفّ الطالب ثمّ صفّ الاستحقاق، فلا تُحسب مرّتين إن أُعيد إرسالها.

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;
interface Actor { id: string; roles: Role[] }

export const HASAD_EXAMINERS: readonly Role[] = [Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
export const isHasadManager = (a: { roles: Role[] }) => a.roles.some((r) => r === Role.CIRCLE_MANAGER || r === Role.SUPER_ADMIN);
const isExaminer = (a: { roles: Role[] }) => a.roles.some((r) => HASAD_EXAMINERS.includes(r));

/** بندٌ نظاميٌّ لخصم المحاولة الثالثة (كبند السوق): المقدار في الحركة لا فيه. */
export const HASAD_PENALTY_ITEM_ID = "system-hasad-penalty";

export const lockStudent = (tx: Tx, studentId: string) => tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`;

// ─────────── الفتح ───────────

export interface OpenArgs { studentId: string; kind: CaseKind; refId?: string; hizbIds?: string[]; dueAt?: Date; actorId: string; reason: string }

/** يفتح استحقاقاً. ومن له مثلُه مفتوحاً لا يُكرَّر (يُعاد null). */
export async function openCase(tx: Tx, a: OpenArgs): Promise<HasadCase | null> {
  const refId = a.refId ?? "";
  if (await tx.hasadCase.findFirst({ where: { studentId: a.studentId, kind: a.kind, refId, status: { in: OPEN_STATUSES } }, select: { id: true } })) return null;
  const row = await tx.hasadCase.create({ data: { studentId: a.studentId, kind: a.kind, refId, hizbIds: a.hizbIds ?? [], dueAt: a.dueAt ?? new Date(), openedById: a.actorId } });
  if (a.hizbIds?.length) {
    const now = new Date();
    for (const stageId of a.hizbIds) {
      await tx.stageProgress.upsert({
        where: { studentId_stageId: { studentId: a.studentId, stageId } },
        update: { state: ProgressState.AWAITING_HASAD, readyDeclaredAt: now },
        create: { studentId: a.studentId, stageId, state: ProgressState.AWAITING_HASAD, startedAt: now, readyDeclaredAt: now },
      });
    }
  }
  await emitEvent(tx, { type: "HASAD_DUE", subjectType: "Student", subjectId: a.studentId, actorId: a.actorId, payload: { caseId: row.id, kind: a.kind, refId, reason: a.reason } });
  return row;
}

/**
 * بعد حفظٍ متقن: من أتمّ به حزباً استحقّ حصاده، ومن أتمّ مرحلةً فحصادٌ واحدٌ للمرحلة يشمل حزبه.
 * لا يُحسب ما كان قد جاوزه قبل هذه الجلسة، ولا ما حُصد.
 */
export async function openDueHasads(tx: Tx, a: { studentId: string; actorId: string; date: Date; range: Bounds }): Promise<CaseKind | null> {
  const span = maraqiKeySpan(a.range, (s) => SURAH_AYAH_COUNTS[s]);
  const [before, hizbs, phases] = await Promise.all([memorizedUpTo([a.studentId], tx, a.date), loadHizbs(tx), loadMaraqiPhases(tx)]);
  const reached = before.get(a.studentId) ?? -1;
  const passed = (end: number) => end >= span.first && end <= span.last && end > reached;
  const ended = { hizbs: hizbs.filter((h) => passed(h.last)), phases: phases.filter((p) => passed(p.endKey)) };
  if (ended.hizbs.length + ended.phases.length === 0) return null;

  const done = new Set((await tx.stageProgress.findMany({
    where: { studentId: a.studentId, state: ProgressState.COMPLETED, stageId: { in: [...ended.hizbs, ...ended.phases].map((x) => x.id) } }, select: { stageId: true },
  })).map((r) => r.stageId));
  const hizbIds = ended.hizbs.filter((h) => !done.has(h.id)).map((h) => h.id);
  const phase = ended.phases.filter((p) => !done.has(p.id)).at(-1);
  const kind: CaseKind | null = phase ? "STAGE" : hizbIds.length ? "HIZB" : null;
  if (!kind) return null;
  await openCase(tx, { studentId: a.studentId, actorId: a.actorId, kind, refId: phase?.id ?? hizbIds.at(-1), hizbIds, reason: "COMPLETED" });
  return kind;
}

// ─────────── جلسة المختبِر ───────────

export interface AttemptView {
  caseId: string;
  attemptId: string;
  studentId: string;
  name: string;
  circle: string;
  kind: CaseKind;
  label: string | null;
  attemptNo: number;
  steps: ScopeStep[];
  position: number;
  reached: number;
  plannedSessions: number;
  /** آخر وجهٍ مقترحٍ لكلّ جلسة. */
  sessionEnds: number[];
  sessionNo: number;
  findings: Findings;
}

async function lockCase(tx: Tx, caseId: string): Promise<HasadCase> {
  const found = await tx.hasadCase.findUnique({ where: { id: caseId }, select: { studentId: true } });
  if (!found) throw verr("hasadCaseNotFound");
  await lockStudent(tx, found.studentId);
  return (await tx.hasadCase.findUnique({ where: { id: caseId } }))!;
}

const assertDue = (c: HasadCase) => {
  if (c.status !== HasadCaseStatus.DUE || c.dueAt > new Date()) throw verr("hasadCaseNotDue");
};

/** المختبِر محايدٌ أبداً: ليس معلّم الطالب ولا عريف حلقته. */
async function assertExaminer(actor: Actor, caseId: string, db: PrismaClient): Promise<void> {
  if (!isExaminer(actor)) throw aerr("notAuthorized");
  const c = await db.hasadCase.findUnique({ where: { id: caseId }, select: { studentId: true } });
  if (!c) throw verr("hasadCaseNotFound");
  await assertCanExamine({ examinerUserId: actor.id, studentId: c.studentId }, db);
}

interface SessionRow { on: string; examinerId: string; from: number }
const json = (v: unknown) => v as Prisma.InputJsonValue;

/** يبدأ المحاولة، أو يكملها من حيث وقفت. */
export async function openAttempt(actor: Actor, caseId: string, db: PrismaClient = prisma): Promise<AttemptView> {
  await assertExaminer(actor, caseId, db);
  const attempt = await db.$transaction(async (tx) => {
    const c = await lockCase(tx, caseId);
    assertDue(c);
    const on = makkahDayDate(new Date());
    const live = await tx.hasadAttempt.findFirst({ where: { caseId, status: HasadAttemptStatus.IN_PROGRESS } });
    if (live) {
      const sessions = live.sessions as unknown as SessionRow[];
      if (sessions.at(-1)?.on === on && live.examinerId === actor.id) return live;
      const next = sessions.at(-1)?.on === on ? sessions : [...sessions, { on, examinerId: actor.id, from: live.position }];
      return tx.hasadAttempt.update({ where: { id: live.id }, data: { examinerId: actor.id, sessions: json(next) } });
    }
    const { steps, upToKey } = await loadScope(c.studentId, tx);
    if (steps.length === 0) throw verr("hasadNothingMemorized");
    return tx.hasadAttempt.create({
      data: {
        caseId, studentId: c.studentId, no: c.attempts + 1, examinerId: actor.id, upToKey, steps: json(steps),
        plannedSessions: sessionsForHizbCount(hizbCountOf(steps)),
        sessions: json([{ on, examinerId: actor.id, from: 0 }] satisfies SessionRow[]), findings: json({ errors: [], hesitations: [] } satisfies Findings),
      },
    });
  });
  const [c, student] = await Promise.all([
    db.hasadCase.findUniqueOrThrow({ where: { id: caseId } }),
    db.student.findUnique({ where: { id: attempt.studentId }, select: { user: { select: { nameAsInId: true } }, enrollments: { where: { endedAt: null }, select: { circle: { select: { nameAr: true } } } } } }),
  ]);
  const steps = attempt.steps as unknown as ScopeStep[];
  return {
    caseId, attemptId: attempt.id, studentId: attempt.studentId, kind: c.kind as CaseKind, attemptNo: attempt.no,
    name: student?.user.nameAsInId ?? "—", circle: student?.enrollments.find((e) => e.circle)?.circle?.nameAr ?? "—",
    label: (await caseLabels([c], db)).get(c.id) ?? null,
    steps, position: attempt.position, reached: attempt.reached, plannedSessions: attempt.plannedSessions,
    sessionEnds: sessionEnds(steps.length, attempt.plannedSessions), sessionNo: (attempt.sessions as unknown as SessionRow[]).length,
    findings: attempt.findings as unknown as Findings,
  };
}

/** اسم ما استُحقّ لأجله: الحزب، أو المرحلة، أو الفصل. */
export async function caseLabels(cases: { id: string; kind: HasadType; refId: string }[], db: Db): Promise<Map<string, string>> {
  const refs = (kinds: HasadType[]) => cases.filter((c) => c.refId && kinds.includes(c.kind)).map((c) => c.refId);
  const [stages, seasons] = await Promise.all([
    db.stage.findMany({ where: { id: { in: refs([HasadType.HIZB, HasadType.STAGE]) } }, select: { id: true, nameAr: true } }),
    db.hasadSeason.findMany({ where: { id: { in: refs([HasadType.SEASONAL]) } }, select: { id: true, name: true } }),
  ]);
  const names = new Map([...stages.map((s) => [s.id, s.nameAr] as const), ...seasons.map((s) => [s.id, s.name] as const)]);
  return new Map(cases.flatMap((c) => { const n = names.get(c.refId); return n ? [[c.id, n] as const] : []; }));
}

/** يقرأ ما رُصد، ويرفض ما ليس في وجهه: الخطأ بآيته، والتردّد بوجهه. */
export function parseCaseFindings(raw: unknown, steps: readonly ScopeStep[]): Findings {
  const f = (raw ?? {}) as { errors?: unknown; hesitations?: unknown };
  if (!Array.isArray(f.errors) || !Array.isArray(f.hesitations)) throw verr("hasadErrorsListRequired");
  const within = (step: number, surah?: number, ayah?: number) => {
    const parts = steps[step]?.parts;
    if (!parts || !parts.some((p) => p.surah === surah && ayah! >= p.from && ayah! <= p.to)) throw verr("hasadFaceOutOfRange");
  };
  const word = (w: unknown) => (Number.isInteger(w) && (w as number) >= 0 ? { word: w as number } : {});
  const errors = (f.errors as Partial<FindingError>[]).map((e): FindingError => {
    if (!["WORD", "LETTER", "FORGOTTEN_AYAH"].includes(e?.errorType ?? "")) throw verr("hasadUnknownErrorType");
    within(e.step!, e.surah, e.ayah);
    return { step: e.step!, errorType: e.errorType!, surah: e.surah!, ayah: e.ayah!, ...word(e.word) };
  });
  const hesitations = (f.hesitations as Partial<FindingHesitation>[]).map((h): FindingHesitation => {
    if (!steps[h?.step ?? -1]) throw verr("hasadFaceOutOfRange");
    if (h.surah === undefined) return { step: h.step! };
    within(h.step!, h.surah, h.ayah);
    return { step: h.step!, surah: h.surah, ayah: h.ayah, ...word(h.word) };
  });
  return { errors, hesitations };
}

export interface ProgressInput { attemptId: string; position: number; findings: unknown }

function readProgress(input: ProgressInput, attempt: { steps: Prisma.JsonValue; reached: number }) {
  const steps = attempt.steps as unknown as ScopeStep[];
  if (!Number.isInteger(input.position) || !steps[input.position]) throw verr("hasadFaceOutOfRange");
  return { steps, findings: parseCaseFindings(input.findings, steps), position: input.position, reached: Math.max(attempt.reached, input.position) };
}

/** يحفظ التقدّم، فتُكمَل الجلسة من حيث انتهت ولو أكملها مختبِرٌ آخر. */
export async function saveAttempt(actor: Actor, caseId: string, input: ProgressInput, db: PrismaClient = prisma): Promise<void> {
  await assertExaminer(actor, caseId, db);
  await db.$transaction(async (tx) => {
    assertDue(await lockCase(tx, caseId));
    const attempt = await tx.hasadAttempt.findFirst({ where: { id: input.attemptId, caseId, status: HasadAttemptStatus.IN_PROGRESS } });
    if (!attempt) throw verr("hasadCaseNotDue");
    const { findings, position, reached } = readProgress(input, attempt);
    await tx.hasadAttempt.update({ where: { id: attempt.id }, data: { position, reached, findings: json(findings), examinerId: actor.id } });
  });
}

export interface AttemptOutcome {
  hasadId: string;
  rank: HizbRank;
  totalErrors: number;
  attemptNo: number;
  /** OPEN: عاد حفظه · AWAITING_APPROVAL: ينتظر الإدارة · RETRY: يراجع ويعيد · RESTART: يبدأ من الفاتحة. */
  next: "OPEN" | "AWAITING_APPROVAL" | "RETRY" | "RESTART";
  /** ما خُصم فعلاً. */
  penalty: number;
}

/**
 * يختم المحاولة ويُجري أثرها كلّه في معاملةٍ واحدة. ومن أُعيد إرسالها تُعاد نتيجتها كما هي، بلا أثرٍ ثانٍ.
 * تُختم بعد سماع آخر وجه، أو قبله إن رسب في حزبٍ (رسوب حزبٍ رسوبٌ كلّه).
 */
export async function finishAttempt(actor: Actor, caseId: string, input: ProgressInput, db: PrismaClient = prisma): Promise<AttemptOutcome> {
  await assertExaminer(actor, caseId, db);
  return db.$transaction(async (tx) => {
    const c = await lockCase(tx, caseId);
    const attempt = await tx.hasadAttempt.findFirst({ where: { id: input.attemptId, caseId } });
    if (!attempt) throw verr("hasadCaseNotFound");
    if (attempt.status !== HasadAttemptStatus.IN_PROGRESS) return attempt.outcome as unknown as AttemptOutcome;
    assertDue(c);

    const { steps, findings, position, reached } = readProgress(input, attempt);
    const grade = gradeScope(steps, findings);
    const ok = grade.rank !== "FAIL";
    if (ok && reached < steps.length - 1) throw verr("hasadNotFinished");

    const phases = await loadMaraqiPhases(tx);
    const stageId = c.kind === HasadType.HIZB || c.kind === HasadType.STAGE ? c.refId : phaseForFrontier(attempt.upToKey, phases)?.id;
    if (!stageId) throw verr("stageNotFound");
    const last = attempt.upToKey >= 0 ? pointOfKey(attempt.upToKey) : { surah: steps.at(-1)!.parts.at(-1)!.surah, ayah: steps.at(-1)!.parts.at(-1)!.to };
    const { hasadId } = await saveHasad(tx, {
      studentId: c.studentId, stageId, reciterId: actor.id, kind: c.kind, caseId, attemptNo: attempt.no, rank: grade.rank, totalErrors: grade.totalErrors,
      range: { fromSurah: PROGRAM_START.surah, fromAyah: PROGRAM_START.ayah, toSurah: last.surah, toAyah: last.ayah },
      errors: findings.errors.map((e) => ({ pageNo: steps[e.step].page, errorType: e.errorType, surah: e.surah, ayah: e.ayah, word: e.word })),
      hesitations: findings.hesitations.map((h) => ({ faceNo: steps[h.step].page, surah: h.surah, ayah: h.ayah, word: h.word })),
    });
    const examId = c.kind === HasadType.STAGE ? await saveStageExam(tx, c, attempt, { actorId: actor.id, rank: grade.rank, steps }) : null;

    const effect = ok
      ? await pass(tx, c, { actorId: actor.id, rank: grade.rank, upToKey: attempt.upToKey, examId })
      : await fail(tx, c, actor.id);
    // نقاط الحزب بنجاحه، ونقاط المرحلة باعتمادها (settleStageCase).
    if (!ok || c.kind !== HasadType.STAGE) await payHasad(tx, c, { attemptNo: attempt.no, rank: grade.rank, actorId: actor.id });
    const outcome: AttemptOutcome = { hasadId, rank: grade.rank, totalErrors: grade.totalErrors, attemptNo: attempt.no, ...effect };
    await tx.hasadAttempt.update({
      where: { id: attempt.id },
      data: {
        status: ok ? HasadAttemptStatus.PASSED : HasadAttemptStatus.FAILED, examinerId: actor.id, position, reached,
        findings: json(findings), outcome: json(outcome), hasadId, endedAt: new Date(),
      },
    });
    return outcome;
  }, { timeout: 20_000 });
}

type Effect = Pick<AttemptOutcome, "next" | "penalty">;

/** سجلّ اختبار المرحلة (الحكم ٧): تقرؤه الشهادات والتقارير واعتماد الإدارة. */
async function saveStageExam(
  tx: Tx, c: HasadCase, attempt: { plannedSessions: number; startedAt: Date }, a: { actorId: string; rank: HizbRank; steps: ScopeStep[] },
): Promise<string> {
  const ok = a.rank !== "FAIL";
  const exam = await tx.stageExam.create({
    data: {
      studentId: c.studentId, mainStageId: c.refId, examinerId: a.actorId, hizbCount: hizbCountOf(a.steps), plannedSessions: attempt.plannedSessions,
      startedOn: makkahDayStart(attempt.startedAt), status: ok ? StageExamStatus.PASSED : StageExamStatus.FAILED, finalRank: a.rank,
    },
    select: { id: true },
  });
  await emitEvent(tx, {
    type: "STAGE_EXAM_RECORDED", subjectType: "Student", subjectId: c.studentId, actorId: a.actorId,
    payload: { mainStageId: c.refId, status: ok ? "PASSED" : "FAILED", finalRank: a.rank, caseId: c.id },
  });
  return exam.id;
}

async function pass(tx: Tx, c: HasadCase, a: { actorId: string; rank: HizbRank; upToKey: number; examId: string | null }): Promise<Effect> {
  for (const stageId of c.hizbIds) await autoTransitionSubStage(tx, { studentId: c.studentId, stageId, actorId: a.actorId });
  const waits = a.examId !== null;
  await tx.hasadCase.update({
    where: { id: c.id },
    data: waits
      ? { status: HasadCaseStatus.AWAITING_APPROVAL, upToKey: a.upToKey }
      : { status: HasadCaseStatus.PASSED, upToKey: a.upToKey, closedAt: new Date(), closedById: a.actorId },
  });
  if (waits) {
    await proposeInTx(tx, {
      kind: ApprovalKind.STAGE_TRANSITION, subjectType: "StageExam", subjectId: a.examId!, proposedBy: a.actorId,
      payload: { studentId: c.studentId, mainStageId: c.refId, finalRank: a.rank, caseId: c.id },
    });
  }
  return { next: waits ? "AWAITING_APPROVAL" : "OPEN", penalty: 0 };
}

async function fail(tx: Tx, c: HasadCase, actorId: string): Promise<Effect> {
  const attempts = c.attempts + 1;
  if (attempts < MAX_ATTEMPTS) {
    await tx.hasadCase.update({ where: { id: c.id }, data: { attempts } });
    return { next: "RETRY", penalty: 0 };
  }
  const penalty = await charge(tx, c.studentId, actorId);
  await tx.hasadCase.update({ where: { id: c.id }, data: { attempts, status: HasadCaseStatus.RESTARTED, penalty, closedAt: new Date(), closedById: actorId } });
  await applyRestart(tx, { studentId: c.studentId, actorId, start: PROGRAM_START, penalty });
  return { next: "RESTART", penalty };
}

/** يخصم المقدار المضبوط، ولا ينزل الرصيد عن الصفر. */
async function charge(tx: Tx, studentId: string, actorId: string): Promise<number> {
  const { failPenalty } = await getHasadSettings(tx);
  const { _sum } = await tx.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } });
  const amount = Math.min(failPenalty, Math.max(0, _sum.amount ?? 0));
  if (amount === 0) return 0;
  await tx.pointItem.upsert({
    where: { id: HASAD_PENALTY_ITEM_ID }, update: {},
    create: { id: HASAD_PENALTY_ITEM_ID, nameAr: "المحاولة الثالثة في الحصاد", value: -1, grantSource: PointGrantSource.AUTO, active: true },
  });
  await tx.pointTransaction.create({
    data: { studentId, pointItemId: HASAD_PENALTY_ITEM_ID, amount: -amount, grantSource: PointGrantSource.AUTO, grantedByUserId: actorId },
  });
  return amount;
}

// ─────────── الغياب والإلغاء ───────────

/** غاب عن موعده: يُثبت، ولا يُعدّ محاولة. مرّةً في اليوم. */
export async function markAbsent(actor: Actor, caseId: string, db: PrismaClient = prisma): Promise<void> {
  await assertExaminer(actor, caseId, db);
  await db.$transaction(async (tx) => {
    const c = await lockCase(tx, caseId);
    assertDue(c);
    const today = makkahDayStart(new Date());
    if (c.lastAbsentOn?.getTime() === today.getTime()) return;
    await tx.hasadCase.update({ where: { id: c.id }, data: { absences: { increment: 1 }, lastAbsentOn: today } });
    await emitEvent(tx, { type: "HASAD_ABSENT", subjectType: "Student", subjectId: c.studentId, actorId: actor.id, payload: { caseId: c.id, kind: c.kind } });
  });
}

/** تُلغي الإدارة ما فُتح خطأً، ما لم تُسمع فيه محاولة. */
export async function cancelCase(actor: Actor, caseId: string, db: PrismaClient = prisma): Promise<void> {
  if (!isHasadManager(actor)) throw aerr("notAuthorized");
  await db.$transaction(async (tx) => {
    const c = await lockCase(tx, caseId);
    if (c.status !== HasadCaseStatus.DUE || c.attempts > 0 || (await tx.hasadAttempt.count({ where: { caseId } })) > 0) throw verr("hasadCaseNotCancellable");
    await cancelRows(tx, [c], actor.id);
  });
}

/** يُلغي استحقاقاتٍ لم تبدأ، وتعود أحزابها قيد الحفظ. */
export async function cancelRows(tx: Tx, cases: Pick<HasadCase, "id" | "studentId" | "kind" | "hizbIds">[], actorId: string): Promise<void> {
  await tx.hasadCase.updateMany({ where: { id: { in: cases.map((c) => c.id) } }, data: { status: HasadCaseStatus.CANCELLED, closedAt: new Date(), closedById: actorId } });
  for (const c of cases) {
    if (c.hizbIds.length) {
      await tx.stageProgress.updateMany({
        where: { studentId: c.studentId, stageId: { in: c.hizbIds }, state: ProgressState.AWAITING_HASAD },
        data: { state: ProgressState.IN_PROGRESS, readyDeclaredAt: null },
      });
    }
    await emitEvent(tx, { type: "HASAD_CANCELLED", subjectType: "Student", subjectId: c.studentId, actorId, payload: { caseId: c.id, kind: c.kind } });
  }
}

/** بتّت الإدارة في نجاح المرحلة: الاعتماد يفتح الحفظ، والرفض يُعيده إلى الحصاد. */
export async function settleStageCase(tx: Tx, a: { caseId: string; approved: boolean; actorId: string }): Promise<void> {
  const { count } = await tx.hasadCase.updateMany({
    where: { id: a.caseId, status: HasadCaseStatus.AWAITING_APPROVAL },
    data: a.approved ? { status: HasadCaseStatus.PASSED, closedAt: new Date(), closedById: a.actorId } : { status: HasadCaseStatus.DUE, upToKey: null },
  });
  if (count === 0) throw verr("proposalAlreadyDecided");
  if (!a.approved) return;
  const c = await tx.hasadCase.findUniqueOrThrow({ where: { id: a.caseId } });
  const passed = await tx.hasadAttempt.findFirst({ where: { caseId: c.id, status: HasadAttemptStatus.PASSED }, orderBy: { no: "desc" } });
  if (passed) await payHasad(tx, c, { attemptNo: passed.no, rank: (passed.outcome as unknown as AttemptOutcome).rank, actorId: a.actorId });
}
