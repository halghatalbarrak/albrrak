import { MuddakirFaceState, MuddakirRecitationKind, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { dayDiff, makkahDayDate, memorizationOrder, nextInOrder, stageForPage, stageSequence, type MushafFaceData, type StageBound } from "@/lib/muddakir";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { dateVal, isoOf, latestPositionChange, loadDayEngineSettings, POSITION_ACTION, type PositionChange } from "./muddakir-day";
import { muddakirProgramId } from "./muddakir-profile";
import { loadStages } from "./muddakir-order";

// ═══════════════ المُدَّكِر — موضع الحافظ (§١) ═══════════════
//
// الموضع = أوّل وجهٍ لم يُحفظ، ومصدره حالة الأوجه وحدها. ضبطُه يغيّر الحالات فقط: ما قبله محفوظٌ في
// المراجعة، وما يبدأ منه جديد. لا يُحذف صفٌّ ولا تاريخٌ ولا خطأ، والتغيير نفسه في AuditLog.

type Db = PrismaClient | Prisma.TransactionClient;

async function currentPage(db: Db, studentId: string, order: readonly number[]): Promise<number> {
  const done = await db.muddakirFace.findMany({ where: { studentId, state: { not: MuddakirFaceState.NEW } }, select: { page: true } });
  return nextInOrder(order, new Set(done.map((f) => f.page))) ?? 605; // ٦٠٥ = أتمّ المصحف
}

async function passedStages(db: Db, studentId: string): Promise<number[]> {
  const rows = await db.muddakirRecitation.findMany({ where: { studentId, kind: MuddakirRecitationKind.STAGE, passed: true }, select: { stage: true } });
  return [...new Set(rows.map((r) => r.stage))].sort((a, b) => a - b);
}

export interface HafizPosition {
  /** أوّل وجهٍ لم يُحفظ؛ ٦٠٥ = أتمّ المصحف. */
  page: number;
  /** اتجاه الحفظ: «من الناس» (٦ ← ١)، وإلّا «من البقرة» (١ ← ٦). */
  fromNas: boolean;
  passedStages: number[];
  faces: MushafFaceData[];
  stages: StageBound[];
  last: { from: number; to: number; at: string; by: string } | null;
}

/** أرقام المراحل السابقة لمرحلةٍ في اتجاه الحفظ. */
function stagesBefore(stages: readonly StageBound[], fromNas: boolean, stage: number): number[] {
  const seq = stageSequence(stages, fromNas).map((s) => s.stage);
  return seq.slice(0, seq.indexOf(stage));
}

/** ما تحتاجه نافذة «تعديل موضع الحافظ». */
export async function getHafizPosition(studentId: string, db: PrismaClient = prisma): Promise<HafizPosition> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { fromNas: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  const [passed, faces, stages, change] = await Promise.all([
    passedStages(db, studentId),
    db.mushafFace.findMany({ orderBy: { page: "asc" }, select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } }),
    muddakirProgramId(db).then((id) => loadStages(db, id)),
    latestPositionChange(db, studentId),
  ]);
  const page = await currentPage(db, studentId, memorizationOrder(stages, profile.fromNas));
  const by = change && (await db.user.findUnique({ where: { id: change.actorId }, select: { nameAsInId: true } }));
  return { page, fromNas: profile.fromNas, passedStages: passed, faces, stages, last: change && { from: change.from, to: change.to, at: change.at.toISOString(), by: by?.nameAsInId ?? "—" } };
}

/**
 * يضبط الوجه الذي يبدأ منه الحافظ، في أيّ وقت. الصلاحيّة على المستدعي (caps.manage).
 * • ما قبله **بحسب اتجاه الحفظ**: غيرُ المحفوظ منه يُعدّ محفوظاً ويدخل المراجعة. ولا يبقى في الربط إلا
 *   الحديث: ما حفظه في المنصّة ولم يتجاوز نافذة الربط. (والرجوع لا يُخرج من الربط شيئاً.)
 * • ما يبدأ منه: يعود جديداً، وتبقى تواريخه وأخطاؤه وأيّامه.
 * • المرحلة تُحسب منه. واعتماد ما قبلها اختيارٌ من المدير.
 */
export async function setHafizPosition(
  args: { studentId: string; page: number; actorId: string; certifyPrevious?: boolean; /** غيابه يُبقي اتجاهه. */ fromNas?: boolean },
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<PositionChange & { stage: number; certified: number[] }> {
  const { studentId, page, actorId } = args;
  if (!Number.isInteger(page) || page < 1 || page > 604) throw verr("invalidStartPage");
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true, fromNas: true, track: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  if (profile.phase !== "MEMORIZE") throw verr("positionAfterMemorize");
  const fromNas = args.fromNas ?? profile.fromNas;
  const programId = await muddakirProgramId(db);
  const stages = await loadStages(db, programId);
  const stage = stageForPage(stages, page) ?? 1;
  const order = memorizationOrder(stages, fromNas);
  const old = memorizationOrder(stages, profile.fromNas);
  const at = order.indexOf(page);
  const before = order.slice(0, at), after = order.slice(at);
  const windowDays = (await loadDayEngineSettings(db, programId)).ribatWindowDays[String(profile.track)] ?? 0;
  const today = dateVal(makkahDayDate(now));

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "MuddakirProfile" WHERE "studentId" = ${studentId} FOR UPDATE`; // ضغطتان معاً لا تتداخلان
    const from = await currentPage(tx, studentId, old);
    const passed = await passedStages(tx, studentId);
    const certified = args.certifyPrevious ? stagesBefore(stages, fromNas, stage).filter((s) => !passed.includes(s)) : [];

    const toReview = { state: MuddakirFaceState.IN_REVIEW, reviewEnteredOn: today };
    await tx.muddakirFace.updateMany({ where: { studentId, page: { in: before }, state: MuddakirFaceState.NEW }, data: toReview });
    if (fromNas !== profile.fromNas || at > (old.includes(from) ? old.indexOf(from) : old.length)) {
      const ribat = await tx.muddakirFace.findMany({ where: { studentId, page: { in: before }, state: { in: [MuddakirFaceState.IN_RIBAT, MuddakirFaceState.HEARD] } }, select: { page: true, firstMemorizedOn: true } });
      const aged = ribat.filter((f) => !f.firstMemorizedOn || dayDiff(isoOf(today), isoOf(f.firstMemorizedOn)) > windowDays).map((f) => f.page);
      await tx.muddakirFace.updateMany({ where: { studentId, page: { in: aged } }, data: toReview });
    }
    // بلا firstMemorizedOn: لا نعرف متى حفظه، ولا نخترع تاريخاً.
    await tx.muddakirFace.createMany({ data: before.map((p) => ({ studentId, page: p, ...toReview })), skipDuplicates: true });
    await tx.muddakirFace.updateMany({ where: { studentId, page: { in: after }, state: { not: MuddakirFaceState.NEW } }, data: { state: MuddakirFaceState.NEW } });

    await tx.muddakirProfile.update({ where: { studentId }, data: { startPage: page, currentStageId: String(stage), fromNas } });
    if (certified.length) {
      await tx.muddakirRecitation.createMany({
        data: certified.map((s) => ({ studentId, kind: MuddakirRecitationKind.STAGE, stage: s, passed: true, examinerId: actorId, recitedOn: today, isLegacy: true })),
      });
    }
    await tx.auditLog.create({ data: { action: POSITION_ACTION, entity: "MuddakirProfile", entityId: studentId, actorId, at: now, label: JSON.stringify({ from, to: page, certified, fromNas, wasFromNas: profile.fromNas }) } });
    await emitEvent(tx, { type: "MUDDAKIR_POSITION_SET", subjectType: "Student", subjectId: studentId, actorId, payload: { from, to: page, stage, certified, fromNas } });
    return { from, to: page, at: now, actorId, stage, certified };
  }, { timeout: 20_000 });
}

/**
 * موضع البداية عند الإضافة والإلحاق والاستيراد: الصفحة إن ذُكرت، وإلّا أوّل المرحلة المختارة، وإلّا أوّل
 * الاتجاه. ومن يبدأ «من البقرة» بلا مرحلةٍ ولا صفحة لا يُكتب له شيء (هو حاله).
 */
export async function setStartPosition(
  args: { studentId: string; actorId: string; fromNas?: boolean; stage?: number; page?: number },
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<void> {
  const fromNas = args.fromNas ?? false;
  if (args.page === undefined && !fromNas && (args.stage ?? 1) === 1) return;
  let page = args.page;
  if (page === undefined) {
    const stages = await loadStages(db, await muddakirProgramId(db));
    page = (stages.find((s) => s.stage === args.stage) ?? stageSequence(stages, fromNas)[0]).startPage;
  }
  await setHafizPosition({ studentId: args.studentId, page, actorId: args.actorId, fromNas }, db, now);
}
