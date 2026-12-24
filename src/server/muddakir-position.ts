import { MuddakirFaceState, MuddakirRecitationKind, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate, stageForPage, type MushafFaceData, type StageBound } from "@/lib/muddakir";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { dateVal, latestPositionChange, POSITION_ACTION, type PositionChange } from "./muddakir-day";
import { muddakirProgramId } from "./muddakir-profile";
import { loadStages } from "./muddakir-stages";

// ═══════════════ المُدَّكِر — موضع الحافظ (§١) ═══════════════
//
// الموضع = أوّل وجهٍ لم يُحفظ، ومصدره حالة الأوجه وحدها. ضبطُه يغيّر الحالات فقط: ما قبله محفوظٌ في
// المراجعة، وما يبدأ منه جديد. لا يُحذف صفٌّ ولا تاريخٌ ولا خطأ، والتغيير نفسه في AuditLog.

type Db = PrismaClient | Prisma.TransactionClient;

async function currentPage(db: Db, studentId: string): Promise<number> {
  const last = await db.muddakirFace.aggregate({ where: { studentId, state: { not: MuddakirFaceState.NEW } }, _max: { page: true } });
  return (last._max.page ?? 0) + 1; // ٦٠٥ = أتمّ المصحف
}

async function passedStages(db: Db, studentId: string): Promise<number[]> {
  const rows = await db.muddakirRecitation.findMany({ where: { studentId, kind: MuddakirRecitationKind.STAGE, passed: true }, select: { stage: true } });
  return [...new Set(rows.map((r) => r.stage))].sort((a, b) => a - b);
}

export interface HafizPosition {
  /** أوّل وجهٍ لم يُحفظ؛ ٦٠٥ = أتمّ المصحف. */
  page: number;
  passedStages: number[];
  faces: MushafFaceData[];
  stages: StageBound[];
  last: { from: number; to: number; at: string; by: string } | null;
}

/** ما تحتاجه نافذة «تعديل موضع الحافظ». */
export async function getHafizPosition(studentId: string, db: PrismaClient = prisma): Promise<HafizPosition> {
  if (!(await db.muddakirProfile.count({ where: { studentId } }))) throw verr("hafizNotEnrolledInMuddakir");
  const [page, passed, faces, stages, change] = await Promise.all([
    currentPage(db, studentId),
    passedStages(db, studentId),
    db.mushafFace.findMany({ orderBy: { page: "asc" }, select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } }),
    muddakirProgramId(db).then((id) => loadStages(db, id)),
    latestPositionChange(db, studentId),
  ]);
  const by = change && (await db.user.findUnique({ where: { id: change.actorId }, select: { nameAsInId: true } }));
  return { page, passedStages: passed, faces, stages, last: change && { from: change.from, to: change.to, at: change.at.toISOString(), by: by?.nameAsInId ?? "—" } };
}

/**
 * يضبط الوجه الذي يبدأ منه الحافظ، في أيّ وقت. الصلاحيّة على المستدعي (caps.manage).
 * • ما قبله: غيرُ المحفوظ منه يُعدّ محفوظاً ويدخل المراجعة. وعند التقدّم ينتقل ما في الربط إلى المراجعة أيضاً.
 * • ما يبدأ منه: يعود جديداً، وتبقى تواريخه وأخطاؤه وأيّامه.
 * • المرحلة تُحسب منه. واعتماد ما قبلها اختيارٌ من المدير.
 */
export async function setHafizPosition(
  args: { studentId: string; page: number; actorId: string; certifyPrevious?: boolean },
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<PositionChange & { stage: number; certified: number[] }> {
  const { studentId, page, actorId } = args;
  if (!Number.isInteger(page) || page < 1 || page > 604) throw verr("invalidStartPage");
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  if (profile.phase !== "MEMORIZE") throw verr("positionAfterMemorize");
  const stage = stageForPage(await loadStages(db, await muddakirProgramId(db)), page) ?? 1;
  const today = dateVal(makkahDayDate(now));

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "MuddakirProfile" WHERE "studentId" = ${studentId} FOR UPDATE`; // ضغطتان معاً لا تتداخلان
    const from = await currentPage(tx, studentId);
    const passed = await passedStages(tx, studentId);
    const certified = args.certifyPrevious ? Array.from({ length: stage - 1 }, (_, i) => i + 1).filter((s) => !passed.includes(s)) : [];

    const toReview = { state: MuddakirFaceState.IN_REVIEW, reviewEnteredOn: today };
    const before = page > from
      ? [MuddakirFaceState.NEW, MuddakirFaceState.IN_RIBAT, MuddakirFaceState.HEARD]
      : [MuddakirFaceState.NEW];
    await tx.muddakirFace.updateMany({ where: { studentId, page: { lt: page }, state: { in: before } }, data: toReview });
    // بلا firstMemorizedOn: لا نعرف متى حفظه، ولا نخترع تاريخاً.
    await tx.muddakirFace.createMany({ data: Array.from({ length: page - 1 }, (_, i) => ({ studentId, page: i + 1, ...toReview })), skipDuplicates: true });
    await tx.muddakirFace.updateMany({ where: { studentId, page: { gte: page }, state: { not: MuddakirFaceState.NEW } }, data: { state: MuddakirFaceState.NEW } });

    await tx.muddakirProfile.update({ where: { studentId }, data: { startPage: page, currentStageId: String(stage) } });
    if (certified.length) {
      await tx.muddakirRecitation.createMany({
        data: certified.map((s) => ({ studentId, kind: MuddakirRecitationKind.STAGE, stage: s, passed: true, examinerId: actorId, recitedOn: today, isLegacy: true })),
      });
    }
    await tx.auditLog.create({ data: { action: POSITION_ACTION, entity: "MuddakirProfile", entityId: studentId, actorId, at: now, label: JSON.stringify({ from, to: page, certified }) } });
    await emitEvent(tx, { type: "MUDDAKIR_POSITION_SET", subjectType: "Student", subjectId: studentId, actorId, payload: { from, to: page, stage, certified } });
    return { from, to: page, at: now, actorId, stage, certified };
  }, { timeout: 20_000 });
}
