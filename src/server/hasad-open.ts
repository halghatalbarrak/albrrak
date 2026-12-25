import { HasadCaseStatus, HasadType, ProgramKey, ProgressState, StudentState, type Prisma, type PrismaClient, type Role } from "@prisma/client";

import type { CaseKind } from "@/lib/hasad-rating";
import { newestFirst } from "@/lib/date-order";
import { prisma } from "@/lib/prisma";
import { actorHasCapability, assertCapability } from "./authz";
import { getDisabledCircles } from "./circle-disable";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { cancelRows, isHasadManager, lockStudent, openCase } from "./hasad-cases";
import { OPEN_STATUSES } from "./hasad-hold";
import { loadHizbs, memorizedUpTo } from "./hasad-memorized";
import { loadMaraqiPhases } from "./maraqi-phase";

// ما تفتحه الإدارة بيدها (الحكم ١٠): الحصاد الفصليّ، والطارئ، وإيقاف من تجاوز بلا حصاد.

type Db = PrismaClient | Prisma.TransactionClient;
interface Actor { id: string; roles: Role[] }
const assertManager = (a: Actor) => { if (!isHasadManager(a)) throw aerr("notAuthorized"); };

export interface MaraqiStudent { id: string; name: string; circleId: string; circle: string }

/** طلاب مراقي في حلقاتهم العاملة، ممّن له محفوظٌ يُحصد، مع أبعد موضعٍ لكلّ منهم. */
async function maraqiStudents(db: Db, where: { circleIds?: string[]; studentIds?: string[] } = {}): Promise<{ rows: MaraqiStudent[]; reach: Map<string, number> }> {
  const disabled = await getDisabledCircles(db);
  const enrolled = await db.enrollment.findMany({
    where: {
      endedAt: null, program: { key: ProgramKey.MARAQI }, circle: { deletedAt: null, id: { notIn: [...disabled], ...(where.circleIds?.length ? { in: where.circleIds } : {}) } },
      student: { deletedAt: null, state: StudentState.IN_MARAQI, ...(where.studentIds ? { id: { in: where.studentIds } } : {}) },
    },
    select: { studentId: true, circle: { select: { id: true, nameAr: true } }, student: { select: { user: { select: { nameAsInId: true } } } } },
  });
  const all = new Map(enrolled.map((e) => [e.studentId, { id: e.studentId, name: e.student.user.nameAsInId, circleId: e.circle!.id, circle: e.circle!.nameAr }]));
  const reach = await memorizedUpTo([...all.keys()], db);
  return { rows: [...all.values()].filter((r) => reach.has(r.id)).sort((a, b) => a.name.localeCompare(b.name, "ar")), reach };
}

// ─────────── الفصليّ ───────────

export interface SeasonInput { name?: unknown; startsOn?: unknown; endsOn?: unknown; circleIds?: unknown }
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (v: unknown): Date => {
  const d = typeof v === "string" && DAY.test(v) ? new Date(`${v}T00:00:00Z`) : new Date(NaN);
  if (Number.isNaN(d.getTime())) throw verr("fieldRequiredOrInvalid");
  return d;
};
/** بداية ذلك اليوم في مكّة. */
const makkahStart = (d: Date) => new Date(d.getTime() - 3 * 3_600_000);

export async function openSeason(actor: Actor, input: SeasonInput, db: PrismaClient = prisma): Promise<{ id: string; students: number }> {
  assertManager(actor);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const [startsOn, endsOn] = [dayOf(input.startsOn), dayOf(input.endsOn)];
  const circleIds = Array.isArray(input.circleIds) ? [...new Set(input.circleIds.filter((c): c is string => typeof c === "string"))] : [];
  if (!name || name.length > 80) throw verr("fieldRequiredOrInvalid");
  if (endsOn < startsOn) throw verr("hasadSeasonDates");

  return db.$transaction(async (tx) => {
    const { rows } = await maraqiStudents(tx, { circleIds });
    if (rows.length === 0) throw verr("drawNoStudents");
    const season = await tx.hasadSeason.create({ data: { name, startsOn, endsOn, circleIds, openedById: actor.id }, select: { id: true } });
    const start = makkahStart(startsOn), now = new Date();
    // فصلٌ جديدٌ بمعرّفٍ جديد: لا استحقاق سابقاً له، فيُنشأ دفعةً واحدة.
    await tx.hasadCase.createMany({ data: rows.map((r) => ({ studentId: r.id, kind: HasadType.SEASONAL, refId: season.id, dueAt: start > now ? start : now, openedById: actor.id })) });
    await emitEvent(tx, {
      type: "HASAD_SEASON_OPENED", subjectType: "HasadSeason", subjectId: season.id, actorId: actor.id,
      payload: { startsOn: input.startsOn as string, endsOn: input.endsOn as string, circles: circleIds.length, students: rows.length },
    });
    return { id: season.id, students: rows.length };
  }, { timeout: 30_000 });
}

/** يُلغى الفصل لمن لم يبدأ حصاده بعد. ومن بدأ يُكمل. */
export async function cancelSeason(actor: Actor, id: string, db: PrismaClient = prisma): Promise<{ cancelled: number }> {
  assertManager(actor);
  return db.$transaction(async (tx) => {
    const { count } = await tx.hasadSeason.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date() } });
    if (count === 0) throw verr("hasadCaseNotFound");
    const due = await tx.hasadCase.findMany({ where: { kind: HasadType.SEASONAL, refId: id, status: HasadCaseStatus.DUE, attempts: 0 } });
    const started = new Set((await tx.hasadAttempt.findMany({ where: { caseId: { in: due.map((c) => c.id) } }, select: { caseId: true } })).map((a) => a.caseId));
    const rows = due.filter((c) => !started.has(c.id));
    await cancelRows(tx, rows, actor.id);
    await emitEvent(tx, { type: "HASAD_SEASON_CANCELLED", subjectType: "HasadSeason", subjectId: id, actorId: actor.id, payload: { cancelled: rows.length } });
    return { cancelled: rows.length };
  }, { timeout: 30_000 });
}

export interface SeasonStudent { studentId: string; name: string; circle: string; state: "DONE" | "LEFT" | "RESTARTED"; attempts: number }
export interface SeasonView { id: string; name: string; startsOn: string; endsOn: string; cancelled: boolean; done: number; students: SeasonStudent[] }

/** متابعة الفصول: من حُصد ومن بقي. */
export async function listSeasons(db: PrismaClient = prisma, take = 6): Promise<SeasonView[]> {
  const seasons = await db.hasadSeason.findMany({ orderBy: { startsOn: "desc" }, take });
  const cases = await db.hasadCase.findMany({
    where: { kind: HasadType.SEASONAL, refId: { in: seasons.map((s) => s.id) }, status: { not: HasadCaseStatus.CANCELLED } },
    select: { studentId: true, refId: true, status: true, attempts: true },
  });
  const who = await namesOf([...new Set(cases.map((c) => c.studentId))], db);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return newestFirst(seasons, (s) => day(s.startsOn)).map((s) => {
    const students = cases.filter((c) => c.refId === s.id).flatMap((c): SeasonStudent[] => {
      const w = who.get(c.studentId);
      const state = c.status === HasadCaseStatus.PASSED ? "DONE" : c.status === HasadCaseStatus.RESTARTED ? "RESTARTED" : "LEFT";
      return w ? [{ studentId: c.studentId, ...w, state, attempts: c.attempts }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    return { id: s.id, name: s.name, startsOn: day(s.startsOn), endsOn: day(s.endsOn), cancelled: s.cancelledAt !== null, done: students.filter((x) => x.state === "DONE").length, students };
  });
}

export async function namesOf(ids: string[], db: Db): Promise<Map<string, { name: string; circle: string }>> {
  const rows = await db.student.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, user: { select: { nameAsInId: true } }, enrollments: { where: { endedAt: null }, select: { circle: { select: { nameAr: true } } } } },
  });
  return new Map(rows.map((s) => [s.id, { name: s.user.nameAsInId, circle: s.enrollments.find((e) => e.circle)?.circle?.nameAr ?? "—" }]));
}

// ─────────── الطارئ ───────────

export const canStartEmergency = (actor: Actor, db: PrismaClient = prisma): Promise<boolean> => actorHasCapability(actor.id, "HASAD_EMERGENCY", db);

/** من يصلح للحصاد الطارئ: طلاب مراقي ذوو المحفوظ. */
export async function listEmergencyStudents(actor: Actor, db: PrismaClient = prisma): Promise<MaraqiStudent[]> {
  await assertCapability(actor.id, "HASAD_EMERGENCY", db);
  return (await maraqiStudents(db)).rows;
}

/** يبدأ الحصاد الطارئ فوراً، بلا إعلانٍ من المعلّم. */
export async function startEmergency(actor: Actor, studentId: string, db: PrismaClient = prisma): Promise<{ caseId: string }> {
  await assertCapability(actor.id, "HASAD_EMERGENCY", db);
  return db.$transaction(async (tx) => {
    await lockStudent(tx, studentId);
    if ((await maraqiStudents(tx, { studentIds: [studentId] })).rows.length === 0) throw verr("hasadNothingMemorized");
    const row = await openCase(tx, { studentId, kind: "EMERGENCY", actorId: actor.id, reason: "EMERGENCY" });
    if (!row) throw verr("hasadAlreadyDue");
    return { caseId: row.id };
  });
}

// ─────────── الطلاب الحاليّون: تجاوزوا بلا حصاد ───────────

export interface BacklogRow extends MaraqiStudent { kind: Extract<CaseKind, "HIZB" | "STAGE">; refId: string; label: string; /** أحزابٌ جاوزها ولم تُحصد. */ hizbs: number; stages: number }

/**
 * من جاوز حزباً أو مرحلةً بلا حصاد، وليس موقوفاً الآن. لا يوقف أحداً: الإدارة تختار.
 * ما قبل آخر حصادٍ ناجحٍ له محسوبٌ محصوداً، لأنّ النطاق من الفاتحة.
 */
export async function listBacklog(actor: Actor, db: PrismaClient = prisma, studentIds?: string[]): Promise<BacklogRow[]> {
  assertManager(actor);
  const { rows, reach } = await maraqiStudents(db, { studentIds });
  const ids = rows.map((r) => r.id);
  const [hizbs, phases, completed, cases] = await Promise.all([
    loadHizbs(db), loadMaraqiPhases(db),
    db.stageProgress.findMany({ where: { studentId: { in: ids }, state: ProgressState.COMPLETED }, select: { studentId: true, stageId: true } }),
    db.hasadCase.findMany({ where: { studentId: { in: ids }, status: { not: HasadCaseStatus.CANCELLED } }, orderBy: { createdAt: "asc" }, select: { studentId: true, status: true, upToKey: true } }),
  ]);
  const done = new Set(completed.map((c) => `${c.studentId}:${c.stageId}`));
  const open = new Set(cases.filter((c) => OPEN_STATUSES.some((s) => s === c.status)).map((c) => c.studentId));
  const harvested = new Map<string, number>();
  for (const c of cases) {
    if (c.status === HasadCaseStatus.RESTARTED) harvested.delete(c.studentId); // بدأ من الفاتحة
    else if (c.status === HasadCaseStatus.PASSED) harvested.set(c.studentId, Math.max(harvested.get(c.studentId) ?? -1, c.upToKey ?? -1));
  }
  return rows.flatMap((r): BacklogRow[] => {
    if (open.has(r.id)) return [];
    const [at, from] = [reach.get(r.id)!, harvested.get(r.id) ?? -1];
    const left = <T extends { id: string }>(list: T[], end: (x: T) => number) => list.filter((x) => end(x) <= at && end(x) > from && !done.has(`${r.id}:${x.id}`));
    const [h, p] = [left(hizbs, (x) => x.last), left(phases, (x) => x.endKey)];
    const stage = p.at(-1), hizb = h.at(-1);
    if (!stage && !hizb) return [];
    return [{ ...r, kind: stage ? "STAGE" : "HIZB", refId: (stage ?? hizb)!.id, label: stage?.nameAr ?? hizb!.label, hizbs: h.length, stages: p.length }];
  });
}

/** «أوقفه للحصاد» لمن اختارتهم الإدارة. حزبه الأخير وحده يكتمل بالنجاح، فلا تنهال نقاط ما مضى. */
export async function holdForHasad(actor: Actor, studentIds: string[], db: PrismaClient = prisma): Promise<{ held: number }> {
  assertManager(actor);
  if (studentIds.length === 0) throw verr("fieldRequiredOrInvalid");
  let held = 0;
  for (const row of await listBacklog(actor, db, studentIds)) {
    const opened = await db.$transaction(async (tx) => {
      await lockStudent(tx, row.id);
      return openCase(tx, { studentId: row.id, kind: row.kind, refId: row.refId, hizbIds: row.kind === "HIZB" ? [row.refId] : [], actorId: actor.id, reason: "BACKLOG" });
    });
    if (opened) held++;
  }
  return { held };
}
