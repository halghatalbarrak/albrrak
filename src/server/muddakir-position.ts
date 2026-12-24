import { MuddakirFaceState, MuddakirRecitationKind, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { dayDiff, isWhole, makkahDayDate, memorizationOrder, pagesOf, remainingFaces, stageForPage, stagesFrom, stageSequence, toRanges, type FaceRange, type MushafFaceData, type StageBound } from "@/lib/muddakir";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { dateVal, isoOf, loadDayEngineSettings } from "./muddakir-day";
import { muddakirProgramId } from "./muddakir-profile";
import { latestPositionChange, loadJuz, loadStages, POSITION_ACTION, type PositionChange } from "./muddakir-order";

// ═══════════════ المُدَّكِر — موضع الحافظ (§١) ═══════════════
//
// المحفوظ مجموعةُ أوجهٍ (نطاقٌ أو أكثر) لا «آخر وجه»، ومصدره حالة الأوجه وحدها. ضبطُه يغيّر الحالات
// فقط: المحفوظ السابق في المراجعة، وغيره جديد. لا يُحذف صفٌّ ولا تاريخٌ ولا خطأ، والتغيير نفسه في
// AuditLog، ومنه تُقرأ بداية الجديد التي اختارها المدير.

type Db = PrismaClient | Prisma.TransactionClient;

async function memorizedPages(db: Db, studentId: string): Promise<Set<number>> {
  const done = await db.muddakirFace.findMany({ where: { studentId, state: { not: MuddakirFaceState.NEW } }, orderBy: { page: "asc" }, select: { page: true } });
  return new Set(done.map((f) => f.page));
}
/** أوّل وجهٍ سيأتيه؛ ٦٠٥ = أتمّ المصحف. */
const firstLeft = (stages: readonly StageBound[], fromNas: boolean, done: ReadonlySet<number>, change: PositionChange | null): number =>
  remainingFaces(stages, fromNas, done, change?.start ?? null)[0] ?? 605;

async function passedStages(db: Db, studentId: string): Promise<number[]> {
  const rows = await db.muddakirRecitation.findMany({ where: { studentId, kind: MuddakirRecitationKind.STAGE, passed: true }, select: { stage: true } });
  return [...new Set(rows.map((r) => r.stage))].sort((a, b) => a - b);
}

/** المصحف كما تحتاجه شاشات اختيار المحفوظ. */
export interface MushafMap {
  faces: MushafFaceData[];
  stages: StageBound[];
  /** الأجزاء بالصفحات، بقاعدة المراحل نفسها (الوجه المقسوم يتبع الجزء السابق). */
  juz: { juz: number; startPage: number; endPage: number }[];
}

export interface HafizPosition extends MushafMap {
  /** أوّل وجهٍ سيأتيه؛ ٦٠٥ = أتمّ المصحف. */
  page: number;
  /** اتجاه الحفظ: «من الناس» (٦ ← ١)، وإلّا «من البقرة» (١ ← ٦). */
  fromNas: boolean;
  /** محفوظه الآن، نطاقاتٍ بترتيب المصحف. */
  memorized: FaceRange[];
  passedStages: number[];
  last: { from: number; to: number; at: string; by: string } | null;
}

export async function getMushafMap(db: PrismaClient = prisma): Promise<MushafMap> {
  const [faces, stages, juz] = await Promise.all([
    db.mushafFace.findMany({ orderBy: { page: "asc" }, select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } }),
    muddakirProgramId(db).then((id) => loadStages(db, id)),
    loadJuz(db),
  ]);
  return { faces, stages, juz };
}

/** ما تحتاجه نافذة «تعديل موضع الحافظ». */
export async function getHafizPosition(studentId: string, db: PrismaClient = prisma): Promise<HafizPosition> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { fromNas: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  const [passed, map, done, change] = await Promise.all([
    passedStages(db, studentId), getMushafMap(db), memorizedPages(db, studentId), latestPositionChange(db, studentId),
  ]);
  const page = firstLeft(map.stages, profile.fromNas, done, change);
  const by = change && (await db.user.findUnique({ where: { id: change.actorId }, select: { nameAsInId: true } }));
  return { page, fromNas: profile.fromNas, memorized: toRanges([...done]), passedStages: passed, ...map, last: change && { from: change.from, to: change.to, at: change.at.toISOString(), by: by?.nameAsInId ?? "—" } };
}

/**
 * يضبط محفوظ الحافظ والوجه الذي يبدأ منه الجديد، في أيّ وقت. الصلاحيّة على المستدعي (caps.manage).
 * • المحفوظ السابق (`memorized`، نطاقٌ أو أكثر؛ وغيابه = كلّ ما قبل البداية في اتجاهه): غيرُ المحفوظ منه
 *   يُعدّ محفوظاً ويدخل المراجعة. ولا يبقى في الربط إلا الحديث: ما حفظه في المنصّة ولم يتجاوز نافذة
 *   الربط. (وإنقاص المحفوظ لا يُخرج من الربط شيئاً.)
 * • ما سواه: يعود جديداً، وتبقى تواريخه وأخطاؤه وأيّامه.
 * • المرحلة تُحسب من البداية. واعتماد المراحل المحفوظة كاملةً اختيارٌ من المدير.
 */
export async function setHafizPosition(
  args: { studentId: string; page: number; actorId: string; certifyPrevious?: boolean; /** غيابه يُبقي اتجاهه. */ fromNas?: boolean; memorized?: FaceRange[] },
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<{ from: number; to: number; at: Date; actorId: string; stage: number; certified: number[] }> {
  const { studentId, page, actorId } = args;
  assertPosition(page, args.memorized);
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true, fromNas: true, track: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  if (profile.phase !== "MEMORIZE") throw verr("positionAfterMemorize");
  const fromNas = args.fromNas ?? profile.fromNas;
  const programId = await muddakirProgramId(db);
  const stages = await loadStages(db, programId);
  const stage = stageForPage(stages, page) ?? 1;
  const order = memorizationOrder(stages, fromNas);
  const ranges = args.memorized;
  const known = new Set(ranges ? pagesOf(ranges) : order.slice(0, order.indexOf(page)));
  const before = order.filter((p) => known.has(p)), after = order.filter((p) => !known.has(p));
  const change = await latestPositionChange(db, studentId);
  const windowDays = (await loadDayEngineSettings(db, programId)).ribatWindowDays[String(profile.track)] ?? 0;
  const today = dateVal(makkahDayDate(now));

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "MuddakirProfile" WHERE "studentId" = ${studentId} FOR UPDATE`; // ضغطتان معاً لا تتداخلان
    const had = await memorizedPages(tx, studentId);
    const from = firstLeft(stages, profile.fromNas, had, change);
    const passed = await passedStages(tx, studentId);
    const certified = args.certifyPrevious ? stageSequence(stages, fromNas).filter((s) => isWhole(s, known)).map((s) => s.stage).filter((s) => !passed.includes(s)) : [];

    const toReview = { state: MuddakirFaceState.IN_REVIEW, reviewEnteredOn: today };
    await tx.muddakirFace.updateMany({ where: { studentId, page: { in: before }, state: MuddakirFaceState.NEW }, data: toReview });
    if (fromNas !== profile.fromNas || before.some((p) => !had.has(p))) {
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
    await tx.auditLog.create({ data: { action: POSITION_ACTION, entity: "MuddakirProfile", entityId: studentId, actorId, at: now, label: JSON.stringify({ from, to: page, certified, fromNas, wasFromNas: profile.fromNas, ...(ranges && { memorized: toRanges([...known].sort((a, b) => a - b)), stages: stagesFrom(stages, fromNas, known, page) }) }) } });
    await emitEvent(tx, { type: "MUDDAKIR_POSITION_SET", subjectType: "Student", subjectId: studentId, actorId, payload: { from, to: page, stage, certified, fromNas } });
    return { from, to: page, at: now, actorId, stage, certified };
  }, { timeout: 20_000 });
}

const isFace = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 604;
/** يُفحص قبل إنشاء أيّ شيء: وجهٌ صحيح، ونطاقاتٌ صحيحة، والبداية خارجها. */
export function assertPosition(page: unknown, ranges: readonly FaceRange[] | undefined): asserts page is number {
  if (!isFace(page)) throw verr("invalidStartPage");
  if (!(ranges ?? []).every(([a, b]) => isFace(a) && isFace(b) && a <= b)) throw verr("invalidMemorizedRange");
  if (ranges?.some(([a, b]) => page >= a && page <= b)) throw verr("startPageMemorized");
}

/** نطاقات المحفوظ من جسم الطلب — undefined إن لم تُرسَل، وخطأٌ واضحٌ إن كانت بغير شكلها. */
export function rangesFrom(v: unknown): FaceRange[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || !v.every((r) => Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === "number"))) throw verr("invalidMemorizedRange");
  return v as FaceRange[];
}

/**
 * موضع البداية عند الإضافة والإلحاق والاستيراد: المحفوظ والبداية إن ذُكرا، وإلّا الصفحة إن ذُكرت، وإلّا
 * أوّل المرحلة المختارة، وإلّا أوّل الاتجاه. ومن يبدأ «من البقرة» بلا مرحلةٍ ولا صفحة لا يُكتب له شيء (هو حاله).
 */
export async function setStartPosition(
  args: { studentId: string; actorId: string; fromNas?: boolean; stage?: number; page?: number; memorized?: FaceRange[] },
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<void> {
  const fromNas = args.fromNas ?? false;
  if (args.memorized) {
    assertPosition(args.page, args.memorized);
    if (!args.memorized.length && !fromNas && args.page === 1) return;
    await setHafizPosition({ studentId: args.studentId, page: args.page, actorId: args.actorId, fromNas, memorized: args.memorized }, db, now);
    return;
  }
  if (args.page === undefined && !fromNas && (args.stage ?? 1) === 1) return;
  let page = args.page;
  if (page === undefined) {
    const stages = await loadStages(db, await muddakirProgramId(db));
    page = (stages.find((s) => s.stage === args.stage) ?? stageSequence(stages, fromNas)[0]).startPage;
  }
  await setHafizPosition({ studentId: args.studentId, page, actorId: args.actorId, fromNas }, db, now);
}
