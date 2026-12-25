import type { AdminMode } from "@/lib/admin-mode";
import { idsIn, studentIn } from "./admin-modes";
import { MuddakirStaffRole, ProgramHistoryReason, ProgramKey, ProgressState, Role, StageKind, StudentState, type Gender, type Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { computeAge } from "./age-policy";
import { assertCircleOpen, getDisabledCircles } from "./circle-disable";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { activeStaffRoles } from "./muddakir-staff";
import { recordProgramEntry } from "./program-placement";

// ═══════════════ تسكين طالبٍ بلا حلقة ═══════════════
// معلّم الحلقة: في حلقته وحدها، طالباً جاهزاً للتسكين. ومدير المدّكر: طلاب المدّكر في أيّ حلقة. والإدارة: الجميع.
// لا نقلَ من حلقةٍ هنا ولا فصل. ومن ينتظر القبول أو اختبار القراءة واعتماد نتيجته لا يُسكَّن قبلهما:
// الحالة لا تصل إلى ما في PROGRAM_OF إلا بعد اعتماد المدير، ومنها يُعرف البرنامج ولا يختاره المُسكِّن.

type Db = PrismaClient | Prisma.TransactionClient;

const PROGRAM_OF: Partial<Record<StudentState, ProgramKey>> = {
  [StudentState.AWAITING_PACE_TEST]: ProgramKey.MARAQI,
  [StudentState.PACE_RETEST_SCHEDULED]: ProgramKey.MARAQI,
  [StudentState.IN_MARAQI]: ProgramKey.MARAQI,
  [StudentState.IN_QAIDAH]: ProgramKey.QAIDAH_MADANIYYAH,
};
const LEFT: readonly StudentState[] = [StudentState.WITHDRAWN, StudentState.COMPLETED, StudentState.GRADUATED, StudentState.REJECTED];

interface Scope { full: boolean; muddakir: boolean; own: string[] }

async function scopeOf(db: Db, actorId: string): Promise<Scope> {
  const user = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  const roles = user?.roles ?? [];
  const full = roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER);
  const [staff, mine] = await Promise.all([
    activeStaffRoles(db, actorId),
    roles.includes(Role.TEACHER) ? db.circleTeacher.findMany({ where: { teacherId: actorId, endedAt: null, circle: { deletedAt: null } }, select: { circleId: true } }) : [],
  ]);
  return { full, muddakir: full || staff.includes(MuddakirStaffRole.MANAGER), own: mine.map((c) => c.circleId) };
}

/** له أن يسكّن أحداً، وإلّا ٤٠٣. */
async function requireScope(db: Db, actorId: string): Promise<Scope> {
  const scope = await scopeOf(db, actorId);
  if (!scope.muddakir && !scope.own.length) throw aerr("placementNotAllowed");
  return scope;
}

export interface PlaceArgs { actorId: string; studentId: string; circleId: string }

export async function placeInCircle(args: PlaceArgs, db: PrismaClient = prisma): Promise<{ circleName: string }> {
  return db.$transaction(async (tx) => {
    const scope = await requireScope(tx, args.actorId);
    // تسكينان معاً: الثاني ينتظر الأوّل ويرى حلقته.
    await tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${args.studentId} FOR UPDATE`;
    const student = await tx.student.findFirst({
      where: { id: args.studentId, deletedAt: null },
      select: {
        state: true, user: { select: { gender: true } },
        enrollments: { where: { endedAt: null }, select: { id: true, circleId: true, programId: true, suspendedAt: true, program: { select: { key: true } } } },
      },
    });
    const active = student?.enrollments[0];
    const isMuddakir = active?.program?.key === ProgramKey.MUDDAKIR;
    // الصلاحية قبل أيّ خبرٍ عن الطالب.
    if (!(scope.full || (isMuddakir ? scope.muddakir : scope.own.includes(args.circleId)))) throw aerr("placementNotAllowed");
    if (!student) throw verr("studentNotFound");
    if (active?.circleId) throw verr("placementHasCircle");
    const key = isMuddakir ? null : PROGRAM_OF[student.state];
    if (active?.suspendedAt || LEFT.includes(student.state) || (!isMuddakir && !key)) throw verr("placementNotReady");

    const circle = await tx.circle.findFirst({ where: { id: args.circleId, deletedAt: null }, select: { nameAr: true, gender: true } });
    if (!circle) throw verr("circleNotFound");
    await assertCircleOpen(args.circleId, tx);
    if (circle.gender !== student.user.gender) throw verr("placementGender");

    if (active) {
      await tx.enrollment.update({ where: { id: active.id }, data: { circleId: args.circleId } });
    } else {
      const program = await tx.program.findUnique({ where: { key: key! }, select: { id: true } });
      if (!program) throw verr("programNotFoundGeneric");
      await tx.enrollment.create({ data: { studentId: args.studentId, circleId: args.circleId, programId: program.id } });
      await recordProgramEntry(tx, { studentId: args.studentId, programId: program.id, reason: ProgramHistoryReason.ASSIGNMENT, actorId: args.actorId });
    }
    await emitEvent(tx, { type: "STUDENT_ENROLLED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorId, payload: { circleId: args.circleId } });
    return { circleName: circle.nameAr };
  });
}

/** طلابٌ من هؤلاء في حلقةٍ ولم يُحدَّد موضعهم بعد: مراقي بلا تسكين، أو القاعدة بلا درسٍ ولا تقييم. */
async function withoutPosition(db: Db, where: Prisma.EnrollmentWhereInput): Promise<string[]> {
  const rows = await db.enrollment.findMany({
    where: { ...where, endedAt: null, suspendedAt: null, student: { deletedAt: null, state: { notIn: [...LEFT] } }, program: { key: { in: [ProgramKey.MARAQI, ProgramKey.QAIDAH_MADANIYYAH] } } },
    select: { studentId: true, program: { select: { key: true } } },
  });
  const studentId = { in: rows.map((r) => r.studentId) };
  const [placed, lessons, evals, sessions, events] = await Promise.all([
    db.maraqiPlacement.findMany({ where: { studentId }, select: { studentId: true } }),
    db.stageProgress.findMany({ where: { studentId, state: ProgressState.COMPLETED, stage: { kind: StageKind.LESSON } }, select: { studentId: true } }),
    db.qaidahDailyEval.findMany({ where: { studentId }, select: { studentId: true } }),
    db.dailySession.findMany({ where: { studentId, hifzMastered: true }, select: { studentId: true }, distinct: ["studentId"] }),
    db.event.findMany({ where: { type: "QAIDAH_PLACED", subjectId: studentId }, select: { subjectId: true } }),
  ]);
  const maraqi = new Set([...placed, ...sessions].map((x) => x.studentId));
  const qaidah = new Set([...[...lessons, ...evals].map((x) => x.studentId), ...events.map((e) => e.subjectId)]);
  return rows.filter((r) => !(r.program?.key === ProgramKey.MARAQI ? maraqi : qaidah).has(r.studentId)).map((r) => r.studentId);
}

/** للمعلّم أن يحدّد موضع طالبٍ في حلقته لم يُحدَّد بعد، مرّةً واحدة. وما بعدها للإدارة، أو بتصحيح الموضع. */
export async function canSetFirstPosition(db: Db, actorId: string, studentId: string): Promise<boolean> {
  const { own } = await scopeOf(db, actorId);
  return own.length > 0 && (await withoutPosition(db, { studentId, circleId: { in: own } })).length > 0;
}

export interface PlacementCandidate { studentId: string; name: string; age: number | null; gender: Gender; program: ProgramKey }
export interface PlacementCircle { id: string; name: string; gender: Gender; own: boolean }
export interface PlacementLog { studentId: string; name: string; circleName: string; by: string; at: string }
export interface PlacementBoard {
  /** بلا حلقة، وجاهزون لها. */
  waiting: PlacementCandidate[];
  circles: PlacementCircle[];
  /** في حلقته، وينقصهم موضعهم من البرنامج. */
  position: (PlacementCandidate & { circleName: string })[];
  /** آخر من سُكّن في نطاقه: من ومتى. */
  recent: PlacementLog[];
}

/** تسكين الجانب: ما يلزم وحده: الاسم والعمر والبرنامج، بلا وليٍّ ولا جوالٍ ولا هويّة. */
export async function getPlacementBoard(actorId: string, mode: AdminMode, db: PrismaClient = prisma, now: Date = new Date()): Promise<PlacementBoard> {
  const scope = await requireScope(db, actorId);
  const disabled = await getDisabledCircles(db);
  const circles = (await db.circle.findMany({
    where: { deletedAt: null, ...(scope.muddakir ? {} : { id: { in: scope.own } }) }, orderBy: { nameAr: "asc" }, select: { id: true, nameAr: true, gender: true },
  })).filter((c) => !disabled.has(c.id));
  const select = { id: true, state: true, user: { select: { nameAsInId: true, birthDate: true, gender: true } }, enrollments: { where: { endedAt: null }, select: { suspendedAt: true, program: { select: { key: true } }, circle: { select: { nameAr: true } } } } } as const;
  const [loose, needy, events] = await Promise.all([
    db.student.findMany({ where: { deletedAt: null, ...studentIn(mode), state: { notIn: [...LEFT] }, enrollments: { none: { endedAt: null, circleId: { not: null } } } }, select }),
    (mode === "muddakir" ? Promise.resolve([]) : withoutPosition(db, { circleId: scope.full ? { not: null } : { in: scope.own } })).then((ids) => db.student.findMany({ where: { id: { in: ids } }, select })),
    db.event.findMany({ where: { type: "STUDENT_ENROLLED" }, orderBy: { createdAt: "desc" }, take: 200, select: { subjectId: true, actorId: true, createdAt: true, payload: true } }),
  ]);
  type Row = (typeof loose)[number];
  const candidate = (s: Row): PlacementCandidate | null => {
    const active = s.enrollments[0];
    const program = active?.program?.key === ProgramKey.MUDDAKIR ? ProgramKey.MUDDAKIR : PROGRAM_OF[s.state];
    if (!program || active?.suspendedAt) return null;
    return { studentId: s.id, name: s.user.nameAsInId, age: s.user.birthDate ? computeAge(s.user.birthDate, now) : null, gender: s.user.gender, program };
  };
  const own = circles.filter((c) => scope.full || scope.own.includes(c.id));
  const mayPlace = (c: PlacementCandidate) => (c.program === ProgramKey.MUDDAKIR ? scope.muddakir && circles.some((x) => x.gender === c.gender) : own.some((x) => x.gender === c.gender));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "ar");

  const circleName = new Map(circles.map((c) => [c.id, c.nameAr]));
  const here = await idsIn(mode, events.map((e) => e.subjectId), db);
  const log = events.filter((e) => here.has(e.subjectId)).flatMap((e) => {
    const circleId = (e.payload as { circleId?: string } | null)?.circleId;
    return circleId && circleName.has(circleId) && (own.some((c) => c.id === circleId) || e.actorId === actorId) ? [{ ...e, circleId }] : [];
  }).slice(0, 10);
  const [students, actors] = await Promise.all([
    db.student.findMany({ where: { id: { in: log.map((e) => e.subjectId) } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: log.flatMap((e) => e.actorId ?? []) } }, select: { id: true, nameAsInId: true } }),
  ]);
  const nameOf = new Map([...students.map((s) => [s.id, s.user.nameAsInId] as const), ...actors.map((a) => [a.id, a.nameAsInId] as const)]);

  return {
    waiting: loose.flatMap((s) => candidate(s) ?? []).filter(mayPlace).sort(byName),
    circles: circles.map((c) => ({ id: c.id, name: c.nameAr, gender: c.gender, own: own.includes(c) })),
    position: needy.flatMap((s) => {
      const active = s.enrollments[0];
      return active?.program && active.circle ? [{ studentId: s.id, name: s.user.nameAsInId, age: s.user.birthDate ? computeAge(s.user.birthDate, now) : null, gender: s.user.gender, program: active.program.key, circleName: active.circle.nameAr }] : [];
    }).sort(byName),
    recent: log.map((e) => ({ studentId: e.subjectId, name: nameOf.get(e.subjectId) ?? "—", circleName: circleName.get(e.circleId)!, by: (e.actorId && nameOf.get(e.actorId)) || "—", at: e.createdAt.toISOString() })),
  };
}
