import { createHash, randomInt } from "node:crypto";

import { ProgramKey, Role, StudentState, type Prisma, type PrismaClient } from "@prisma/client";

import { maraqiKey, maraqiKeySpan } from "@/lib/maraqi-order";
import { makkahDayStart } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import type { RestartFrom } from "@/lib/hasad-rating";
import { getDisabledCircles } from "./circle-disable";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { assertCanExamine, canExamine } from "./examiner-eligibility";
import { saveHasad, type HasadDecisionInput, type HasadErrorInput, type HasadHesitationInput, type HasadOutcome } from "./hasad";
import { gradeHizbHarvest } from "./hasad-grading";
import { applyRestart, resolveRestartStart } from "./hasad-restart";
import { getHasadSettings } from "./hasad-settings";
import { loadMaraqiPhases, phaseForFrontier } from "./maraqi-phase";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";
import { toUtcDateOnly } from "./stage-exam-leave";

// حصاد القرعة (§١٤): الخادم يختار عشوائيّاً ممّن لم يُسحب في الدورة، والعجلة تقف على اختياره.
// لا يتكرّر طالبٌ حتى يُسحب الجميع. و«غائب — أعِده» يُرجعه إلى دورته.

type Db = PrismaClient | Prisma.TransactionClient;
interface Actor { id: string; roles: Role[] }
const EV_CYCLE = "HASAD_DRAW_CYCLE";
const DRAW_ALL: readonly Role[] = [Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
export const HASAD_EXAMINERS: readonly Role[] = [Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
const has = (a: Actor, roles: readonly Role[]) => a.roles.some((r) => roles.includes(r));
export const isHasadManager = (a: Actor) => has(a, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);

/** حلقات مراقي التي يسحب منها: المعلّم من حلقاته، والمختبِر والمدير من الجميع. */
export async function listDrawCircles(actor: Actor, db: PrismaClient = prisma): Promise<{ id: string; name: string }[]> {
  const disabled = await getDisabledCircles(db);
  const rows = await db.circle.findMany({
    where: {
      deletedAt: null, id: { notIn: [...disabled] },
      enrollments: { some: { endedAt: null, program: { key: ProgramKey.MARAQI } } },
      ...(has(actor, DRAW_ALL) ? {} : { teachers: { some: { teacherId: actor.id, endedAt: null } } }),
    },
    orderBy: { nameAr: "asc" },
    select: { id: true, nameAr: true },
  });
  return rows.map((c) => ({ id: c.id, name: c.nameAr }));
}

async function assertCircle(actor: Actor, circleId: string, db: PrismaClient): Promise<void> {
  if (!(await listDrawCircles(actor, db)).some((c) => c.id === circleId)) throw aerr("drawCircleNotYours");
}

/** أبعد موضعٍ أتقنه كلُّ طالب بترتيب الحفظ (مدى الجلسة كلّه لا نهايتها وحدها، وموضع التسكين). بلا محفوظٍ ⟵ لا يُذكر. */
async function memorizedUpTo(studentIds: string[], db: Db): Promise<Map<string, number>> {
  const [placements, sessions] = await Promise.all([
    db.maraqiPlacement.findMany({ where: { studentId: { in: studentIds } }, select: { studentId: true, reachedSurah: true, reachedAyah: true, updatedAt: true } }),
    db.dailySession.findMany({ where: { studentId: { in: studentIds }, hifzMastered: true, hifzFromSurah: { not: null }, hifzToSurah: { not: null } }, select: { studentId: true, date: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true } }),
  ]);
  const out = new Map<string, number>();
  const raise = (id: string, k: number) => out.set(id, Math.max(out.get(id) ?? 0, k));
  const placedOn = new Map(placements.map((p) => [p.studentId, makkahDayStart(p.updatedAt)]));
  for (const p of placements) if (p.reachedSurah != null) raise(p.studentId, maraqiKey(p.reachedSurah, p.reachedAyah ?? 1));
  for (const s of sessions) {
    const from = placedOn.get(s.studentId);
    if (!from || s.date >= from) {
      const range = { fromSurah: s.hifzFromSurah!, fromAyah: s.hifzFromAyah ?? 1, toSurah: s.hifzToSurah!, toAyah: s.hifzToAyah ?? 1 };
      raise(s.studentId, maraqiKeySpan(range, (x) => SURAH_AYAH_COUNTS[x]).last);
    }
  }
  return out;
}

async function loadFaces(db: Db): Promise<{ page: number; last: number }[]> {
  const rows = await db.mushafFace.findMany({ orderBy: { page: "asc" } });
  return rows.map((f) => ({ page: f.page, last: maraqiKeySpan(f, (s) => SURAH_AYAH_COUNTS[s]).last }));
}

interface PoolStudent { id: string; name: string }

/** من تدور عليهم القرعة: في مراقي، وله وجهٌ محفوظٌ على الأقلّ، وليس في إجازة المرحلة. */
async function pool(circleId: string, db: Db): Promise<PoolStudent[]> {
  const rows = await db.enrollment.findMany({
    where: { circleId, endedAt: null, program: { key: ProgramKey.MARAQI }, student: { deletedAt: null, state: StudentState.IN_MARAQI } },
    select: { studentId: true, student: { select: { user: { select: { nameAsInId: true } } } } },
  });
  const ids = rows.map((r) => r.studentId);
  const [reach, faces, leaves] = await Promise.all([
    memorizedUpTo(ids, db), loadFaces(db),
    db.stageExamLeave.findMany({ where: { studentId: { in: ids }, effectiveEndsOn: { gt: toUtcDateOnly(new Date()) } }, select: { studentId: true } }),
  ]);
  const least = faces.reduce((m, f) => Math.min(m, f.last), Infinity);
  const away = new Set(leaves.map((l) => l.studentId));
  return rows
    .filter((r) => (reach.get(r.studentId) ?? -1) >= least && !away.has(r.studentId))
    .map((r) => ({ id: r.studentId, name: r.student.user.nameAsInId }))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

async function cycleState(circleId: string, students: PoolStudent[], db: Db): Promise<{ cycle: number; drawn: Set<string> }> {
  const [last, started] = await Promise.all([
    db.drawLot.aggregate({ where: { circleId }, _max: { cycle: true } }),
    db.event.findFirst({ where: { subjectType: "Circle", subjectId: circleId, type: EV_CYCLE }, orderBy: { createdAt: "desc" }, select: { payload: true } }),
  ]);
  const manual = (started?.payload as { cycle?: number } | null)?.cycle ?? 1;
  const cycle = Math.max(last._max.cycle ?? 1, manual);
  const lots = await db.drawLot.findMany({ where: { circleId, cycle, returned: false }, select: { studentId: true } });
  const drawn = new Set(lots.map((l) => l.studentId));
  // مرّت القرعة على الجميع ⟵ دورةٌ جديدة.
  if (students.length > 0 && students.every((s) => drawn.has(s.id))) return { cycle: cycle + 1, drawn: new Set() };
  return { cycle, drawn };
}

export interface DrawState {
  cycle: number;
  students: (PoolStudent & { drawn: boolean })[];
  /** آخر من وقعت عليه القرعة، ولم يُعَد. */
  current: { lotId: string; studentId: string; name: string; canStart: boolean; result: { rank: string; decision: string } | null } | null;
}

export async function getDraw(actor: Actor, circleId: string, db: PrismaClient = prisma): Promise<DrawState> {
  await assertCircle(actor, circleId, db);
  const students = await pool(circleId, db);
  const { cycle, drawn } = await cycleState(circleId, students, db);
  const lot = await db.drawLot.findFirst({ where: { circleId }, orderBy: { drawnAt: "desc" } });
  let current: DrawState["current"] = null;
  if (lot && !lot.returned) {
    const s = await db.student.findUnique({ where: { id: lot.studentId }, select: { user: { select: { nameAsInId: true } } } });
    const p = (await lotRecord(lot.id, lot.studentId, db))?.payload as { rank: string; decision: string } | undefined;
    current = {
      lotId: lot.id, studentId: lot.studentId, name: s?.user.nameAsInId ?? "—",
      canStart: has(actor, HASAD_EXAMINERS) && (await canExamine({ examinerUserId: actor.id, studentId: lot.studentId }, db)),
      result: p ? { rank: p.rank, decision: p.decision } : null,
    };
  }
  return { cycle, students: students.map((s) => ({ ...s, drawn: drawn.has(s.id) })), current };
}

const lotRecord = (lotId: string, studentId: string, db: Db) =>
  db.event.findFirst({ where: { subjectType: "Student", subjectId: studentId, type: "HASAD_RECORDED", payload: { path: ["lotId"], equals: lotId } }, select: { payload: true } });

/** يسحب طالباً. القفل يمنع سحبَين متزامنَين من اختيار الطالب نفسه. */
export async function drawStudent(actor: Actor, circleId: string, db: PrismaClient = prisma): Promise<{ lotId: string; studentId: string }> {
  await assertCircle(actor, circleId, db);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`draw:${circleId}`}))`;
    const students = await pool(circleId, tx);
    const { cycle, drawn } = await cycleState(circleId, students, tx);
    const left = students.filter((s) => !drawn.has(s.id));
    if (left.length === 0) throw verr("drawNoStudents");
    const studentId = left[randomInt(left.length)].id;
    const lot = await tx.drawLot.create({ data: { circleId, cycle, studentId, drawnById: actor.id }, select: { id: true } });
    return { lotId: lot.id, studentId };
  });
}

async function openLot(actor: Actor, lotId: string, db: PrismaClient) {
  const lot = await db.drawLot.findUnique({ where: { id: lotId } });
  if (!lot) throw verr("drawLotNotFound");
  await assertCircle(actor, lot.circleId, db);
  if (lot.returned || (await lotRecord(lot.id, lot.studentId, db))) throw verr("drawLotClosed");
  return lot;
}

/** «غائب — أعِده»: يرجع إلى من لم يُسحب. */
export async function returnLot(actor: Actor, lotId: string, db: PrismaClient = prisma): Promise<void> {
  const lot = await openLot(actor, lotId, db);
  await db.drawLot.update({ where: { id: lot.id }, data: { returned: true } });
}

/** «دورة جديدة» قبل اكتمال الحاليّة — للمدير. */
export async function startCycle(actor: Actor, circleId: string, db: PrismaClient = prisma): Promise<number> {
  if (!isHasadManager(actor)) throw aerr("notAuthorized");
  await assertCircle(actor, circleId, db);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`draw:${circleId}`}))`;
    const { cycle, drawn } = await cycleState(circleId, await pool(circleId, tx), tx);
    if (drawn.size === 0) return cycle; // دورةٌ لم يُسحب فيها أحدٌ جديدةٌ أصلاً
    await emitEvent(tx, { type: EV_CYCLE, subjectType: "Circle", subjectId: circleId, actorId: actor.id, payload: { cycle: cycle + 1 } });
    return cycle + 1;
  });
}

/** أوجه الحصاد: عشوائيّةٌ من محفوظه، وثابتةٌ لهذه القرعة (تُشتقّ من معرّفها) فلا تتبدّل بإعادة الفتح. */
async function facesOf(lot: { id: string; studentId: string }, db: PrismaClient): Promise<number[]> {
  const [{ drawFaces }, faces, reach] = await Promise.all([getHasadSettings(db), loadFaces(db), memorizedUpTo([lot.studentId], db)]);
  const upTo = reach.get(lot.studentId) ?? -1;
  const order = (page: number) => createHash("sha256").update(`${lot.id}:${page}`).digest("hex");
  return faces.filter((f) => f.last <= upTo).map((f) => ({ page: f.page, o: order(f.page) }))
    .sort((a, b) => a.o.localeCompare(b.o)).slice(0, drawFaces).map((f) => f.page).sort((a, b) => a - b);
}

export async function getLotFaces(actor: Actor, lotId: string, db: PrismaClient = prisma): Promise<number[]> {
  const lot = await openLot(actor, lotId, db);
  await assertCanExamine({ examinerUserId: actor.id, studentId: lot.studentId }, db);
  return facesOf(lot, db);
}

/**
 * يسجّل حصاد القرعة على مرحلة الطالب الأصليّة: لا ينقل حزباً ولا يُتمّ مرحلة. أخطاؤه تدخل خريطة
 * الضعف، وقرار «يبدأ من البداية» يُنفَّذ كغيره.
 */
export async function recordDrawHasad(
  actor: Actor,
  args: { lotId: string; errors: HasadErrorInput[]; hesitations: HasadHesitationInput[]; decision: HasadDecisionInput },
  db: PrismaClient = prisma,
): Promise<HasadOutcome> {
  const lot = await openLot(actor, args.lotId, db);
  await assertCanExamine({ examinerUserId: actor.id, studentId: lot.studentId }, db);
  const pages = await facesOf(lot, db);
  if (pages.length === 0) throw verr("drawNoStudents");
  if ([...args.errors.map((e) => e.pageNo), ...args.hesitations.map((h) => h.faceNo)].some((p) => !pages.includes(p))) throw verr("hasadFaceOutOfRange");

  const grade = gradeHizbHarvest({ errors: args.errors.map((e) => ({ faceNo: e.pageNo, errorType: e.errorType })), hesitations: args.hesitations });
  const [faces, reach, phases] = await Promise.all([
    db.mushafFace.findMany({ where: { page: { in: pages } }, orderBy: { page: "asc" } }),
    memorizedUpTo([lot.studentId], db), loadMaraqiPhases(db),
  ]);
  const phase = phaseForFrontier(reach.get(lot.studentId) ?? null, phases);
  if (!phase) throw verr("stageNotFound");
  const from: RestartFrom | undefined = args.decision.decision === "RESTART" ? args.decision.restartFrom : undefined;
  const start = from ? await resolveRestartStart({ studentId: lot.studentId, from, stageId: phase.id, errors: args.errors }, db) : null;
  const first = faces[0], last = faces[faces.length - 1];

  const saved = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lot:${lot.id}`}))`;
    if (await lotRecord(lot.id, lot.studentId, tx)) throw verr("drawLotClosed");
    const s = await saveHasad(tx, {
      studentId: lot.studentId, stageId: phase.id, reciterId: actor.id, kind: "DRAW", lotId: lot.id,
      range: { fromSurah: first.fromSurah, fromAyah: first.fromAyah, toSurah: last.toSurah, toAyah: last.toAyah },
      rank: grade.rank, totalErrors: grade.totalErrors, errors: args.errors, hesitations: args.hesitations, decision: args.decision,
    });
    if (from && start) await applyRestart(tx, { studentId: lot.studentId, actorId: actor.id, from, start });
    return s;
  });
  return { ...saved, rank: grade.rank, totalErrors: grade.totalErrors, directErrors: grade.directErrors, hesitationErrors: grade.hesitationErrors };
}
