import { GuardianLinkStatus, MuddakirRecitationKind, MuddakirPhase, ProgramKey, ProgressState, Role, StageKind, type Prisma, type PrismaClient } from "@prisma/client";

import type { AdminMode } from "@/lib/admin-mode";
import { prisma } from "@/lib/prisma";
import { maraqiKey } from "@/lib/maraqi-order";
import { enrolledIn, studentIn } from "../admin-modes";
import { aerr } from "../errors";
import { HASAD_RESTARTED, loadMaraqiPhases, maraqiFrontierKey, phaseForFrontier } from "../maraqi-phase";
import { listTathbitLadder } from "../muddakir-config";
import { enrolledHafizIds } from "../muddakir-profile";
import { getStageProgress } from "../muddakir-stages";
import { isPlatformManagerRoles, muddakirCaps } from "../muddakir-staff";
import { journeyOf, type JourneyView } from "./journey";

/** قائمة صفحة «التلعيب»: طلاب من يفتحها، ومع كلٍّ مرحلته الحالية. للعرض وحده. */
export type StageNow = { kind: "STAGE" | "DEGREE"; n: number } | { kind: "NAME"; name: string } | { kind: "PERMANENT" | "DONE" };
export interface GamiStudent { id: string; name: string; circleId: string | null; circleName: string | null; program: ProgramKey | null; stage: StageNow | null }
interface Actor { id: string; roles: Role[] }

/**
 * من يراهم: الإدارة كلَّ الطلاب (وفي وضع مُدَّكِر حفّاظه)، ومدير برنامج مُدَّكِر حفّاظه، ومشرفه من يشرف عليهم،
 * والمعلّم طلاب حلقاته وحدهم. null ⟵ ليست له الصفحة.
 */
async function scope(actor: Actor, mode: AdminMode | undefined, db: PrismaClient): Promise<Prisma.StudentWhereInput | null> {
  const platform = isPlatformManagerRoles(actor.roles);
  if (platform && mode !== "muddakir") return mode === "circles" ? studentIn("circles") : {};
  const own: Prisma.StudentWhereInput[] = [];
  if (!platform && mode !== "muddakir" && actor.roles.includes(Role.TEACHER)) {
    const taught = { enrollments: { some: { ...enrolledIn("circles"), circle: { teachers: { some: { teacherId: actor.id, endedAt: null } } } } } };
    own.push(taught);
  }
  const caps = await muddakirCaps(db, actor);
  if (caps.manage || caps.supervise) {
    const huffaz = await enrolledHafizIds(db);
    const mine = caps.manage ? null : await db.muddakirSupervision.findMany({ where: { supervisorId: actor.id, endedAt: null }, select: { studentId: true } });
    own.push({ id: { in: mine ? mine.map((x) => x.studentId).filter((id) => huffaz.has(id)) : [...huffaz] } });
  }
  return own.length ? { OR: own } : null;
}

export async function countGamiStudents(actor: Actor, mode: AdminMode | undefined, db: PrismaClient = prisma): Promise<number> {
  const where = await scope(actor, mode, db);
  if (!where) throw aerr("notAuthorizedGeneric");
  return db.student.count({ where: { deletedAt: null, ...where } });
}

export async function listGamiStudents(actor: Actor, mode: AdminMode | undefined, db: PrismaClient = prisma): Promise<GamiStudent[]> {
  const where = await scope(actor, mode, db);
  if (!where) throw aerr("notAuthorizedGeneric");
  const students = await db.student.findMany({
    where: { deletedAt: null, ...where },
    select: {
      id: true, user: { select: { nameAsInId: true } },
      enrollments: { where: { endedAt: null }, orderBy: { startedAt: "desc" }, take: 1, select: { program: { select: { key: true } }, circle: { select: { id: true, nameAr: true } } } },
    },
  });
  const rows = students.map((s) => {
    const e = s.enrollments[0], program = e?.program?.key ?? null;
    const circle = program === ProgramKey.MUDDAKIR ? null : e?.circle; // الحافظ بلا حلقة (§١٧)
    return { id: s.id, name: s.user.nameAsInId, circleId: circle?.id ?? null, circleName: circle?.nameAr ?? null, program };
  });
  const of = (key: ProgramKey) => rows.filter((r) => r.program === key).map((r) => r.id);
  const stages = new Map([
    ...(await maraqiStages(of(ProgramKey.MARAQI), db)),
    ...(await qaidahStages(of(ProgramKey.QAIDAH_MADANIYYAH), db)),
    ...(await muddakirStages(of(ProgramKey.MUDDAKIR), db)),
  ]);
  return rows.map((r) => ({ ...r, stage: stages.get(r.id) ?? null })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** رحلة طالبٍ كما يراها هو، دون منح أوسمة: لمن في نطاقه، ولوليّ الأمر أبناؤه في الحلقات. ٤٠٣ لغيرهم، ولوليّ الحافظ (MUDDAKIR_RULES §٢). */
export async function readStudentJourney(actor: Actor, studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyView> {
  const where = await scope(actor, undefined, db);
  const has = (w: Prisma.StudentWhereInput) => db.student.count({ where: { AND: [{ id: studentId, deletedAt: null }, w] } });
  if (where && await has(where)) return journeyOf(studentId, db, now);
  const child = { guardians: { some: { guardianId: actor.id, status: { not: GuardianLinkStatus.UNLINKED } } }, NOT: studentIn("muddakir") };
  if (!(await has(child))) throw aerr("studentOutOfScope");
  // كان حافظاً ثمّ انتقل: رحلته في حلقته وحدها.
  const view = await journeyOf(studentId, db, now), circles = (key: string) => key !== ProgramKey.MUDDAKIR;
  return { ...view, maps: view.maps.filter((x) => circles(x.programKey)), finished: view.finished.filter(circles), roadmaps: view.roadmaps.filter((x) => circles(x.programKey)) };
}

// ── المرحلة الحالية لدفعة: ما تقوله محطّة «الحاليّة» في roadmap.ts، باستعلاماتٍ معدودة ──

async function maraqiStages(ids: string[], db: PrismaClient): Promise<[string, StageNow][]> {
  if (!ids.length) return [];
  const [phases, restarts, farthest] = await Promise.all([
    loadMaraqiPhases(db),
    db.event.findMany({ where: { type: HASAD_RESTARTED, subjectType: "Student", subjectId: { in: ids } }, select: { subjectId: true } }),
    db.dailySession.groupBy({ by: ["studentId", "hifzToSurah"], where: { studentId: { in: ids }, hifzToSurah: { not: null } }, _max: { hifzToAyah: true } }),
  ]);
  const key = new Map<string, number>();
  for (const f of farthest) key.set(f.studentId, Math.max(key.get(f.studentId) ?? -Infinity, maraqiKey(f.hifzToSurah!, f._max.hifzToAyah ?? 1)));
  for (const id of new Set(restarts.map((r) => r.subjectId))) {
    const k = await maraqiFrontierKey(db, id);
    if (k === null) key.delete(id); else key.set(id, k);
  }
  return ids.flatMap((id) => {
    const phase = phaseForFrontier(key.get(id) ?? null, phases);
    return phase ? [[id, { kind: "NAME", name: phase.nameAr }] as [string, StageNow]] : [];
  });
}

async function qaidahStages(ids: string[], db: PrismaClient): Promise<[string, StageNow][]> {
  if (!ids.length) return [];
  const lesson = { kind: StageKind.LESSON, program: { key: ProgramKey.QAIDAH_MADANIYYAH } };
  const [lessons, done] = await Promise.all([
    db.stage.findMany({ where: lesson, orderBy: { ordinal: "asc" }, select: { nameAr: true } }),
    db.stageProgress.groupBy({ by: ["studentId"], where: { studentId: { in: ids }, state: ProgressState.COMPLETED, stage: lesson }, _count: true }),
  ]);
  if (!lessons.length) return [];
  const count = new Map(done.map((d) => [d.studentId, d._count]));
  return ids.map((id) => {
    const next = lessons[count.get(id) ?? 0];
    return [id, next ? { kind: "NAME", name: next.nameAr } : { kind: "DONE" }];
  });
}

async function muddakirStages(ids: string[], db: PrismaClient): Promise<[string, StageNow][]> {
  if (!ids.length) return [];
  const [profiles, passed, ladder] = await Promise.all([
    db.muddakirProfile.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, phase: true, currentStageId: true, tathbitDegree: true } }),
    db.muddakirRecitation.findMany({ where: { studentId: { in: ids }, kind: MuddakirRecitationKind.STAGE, passed: true }, select: { studentId: true, stage: true } }),
    listTathbitLadder(db),
  ]);
  const closed = new Set(passed.map((p) => `${p.studentId}:${p.stage}`));
  const degrees = ladder.filter((d) => d.active);
  return Promise.all(profiles.map(async (p): Promise<[string, StageNow]> => {
    if (p.phase === MuddakirPhase.PERMANENT) return [p.studentId, { kind: "PERMANENT" }];
    if (p.phase === MuddakirPhase.TATHBIT) {
      const d = degrees.find((x) => x.degreeNo === p.tathbitDegree) ?? degrees[0];
      return [p.studentId, d ? { kind: "DEGREE", n: d.degreeNo } : { kind: "PERMANENT" }];
    }
    const n = Math.min(6, Math.max(1, Number(p.currentStageId ?? "1") || 1));
    // أُعيد إلى مرحلةٍ اجتازها: موضعه من الدالّة نفسها التي تنقله.
    return [p.studentId, { kind: "STAGE", n: closed.has(`${p.studentId}:${n}`) ? (await getStageProgress(p.studentId, db)).stage : n }];
  }));
}
