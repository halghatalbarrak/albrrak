import { MuddakirPhase, ProgramKey, ProgressState, Role, StageKind } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { AuthorizationError } from "../errors";
import { countGamiStudents, listGamiStudents, readStudentJourney } from "../gamification/students";
import { getMyJourney } from "../gamification/journey";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// صفحة «التلعيب»: من يرى مَن، ومرحلة كلّ طالب، وفتحُ رحلته لا يمنح وساماً.
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const actor = async (...roles: Role[]) => { const u = await createUser(prisma, { roles }); return { id: u.id, roles }; };
async function inProgram(key: ProgramKey, programId: string, circleId: string | null) {
  const { student, user } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId, programId } });
  return { id: student.id, userId: user.id, key };
}
async function scaffold() {
  const maraqi = await createProgram(prisma, ProgramKey.MARAQI), muddakir = await createProgram(prisma, ProgramKey.MUDDAKIR), primer = await createProgram(prisma, ProgramKey.QAIDAH_MADANIYYAH);
  const circle = await createCircle(prisma, maraqi.id);
  const climber = await inProgram(ProgramKey.MARAQI, maraqi.id, circle.id);
  const reader = await inProgram(ProgramKey.QAIDAH_MADANIYYAH, primer.id, circle.id);
  const hafiz = await inProgram(ProgramKey.MUDDAKIR, muddakir.id, null);
  const other = await inProgram(ProgramKey.MUDDAKIR, muddakir.id, null);
  await prisma.muddakirProfile.create({ data: { studentId: hafiz.id, track: 1, currentStageId: "3" } });
  await prisma.muddakirProfile.create({ data: { studentId: other.id, track: 1, phase: MuddakirPhase.PERMANENT } });
  return { maraqi, primer, circle, climber, reader, hafiz, other };
}
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe("نطاق قائمة التلعيب", () => {
  it("الإدارة الكلّ، وفي كلّ وضعٍ طلابه", async () => {
    const s = await scaffold();
    for (const role of [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]) {
      const a = await actor(role);
      expect(ids(await listGamiStudents(a, undefined, prisma))).toEqual(ids([s.climber, s.reader, s.hafiz, s.other]));
      expect(ids(await listGamiStudents(a, "circles", prisma))).toEqual(ids([s.climber, s.reader]));
      expect(ids(await listGamiStudents(a, "muddakir", prisma))).toEqual(ids([s.hafiz, s.other]));
      expect(await countGamiStudents(a, "circles", prisma)).toBe(2);
    }
  });

  it("مدير برنامج المُدَّكِر حفّاظه، ومشرفه من يشرف عليهم وحدهم، ولو طلب وضعاً آخر", async () => {
    const s = await scaffold();
    const manager = await actor(Role.TEACHER);
    await prisma.muddakirStaff.create({ data: { userId: manager.id, role: "MANAGER", assignedBy: manager.id } });
    expect(ids(await listGamiStudents(manager, "circles", prisma))).toEqual(ids([s.hafiz, s.other]));
    const sup = await actor(Role.ARIF);
    await prisma.muddakirSupervision.create({ data: { supervisorId: sup.id, studentId: s.hafiz.id } });
    expect(ids(await listGamiStudents(sup, "circles", prisma))).toEqual([s.hafiz.id]);
    await expect(readStudentJourney(sup, s.hafiz.id, prisma)).resolves.toMatchObject({ justAwarded: [] });
    await expect(readStudentJourney(sup, s.other.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(readStudentJourney(manager, s.climber.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("المعلّم ووليّ الأمر والطالب والمانح: 403", async () => {
    const s = await scaffold();
    for (const role of [Role.TEACHER, Role.GUARDIAN, Role.STUDENT, Role.DONOR, Role.RECITER]) {
      const a = await actor(role);
      await expect(listGamiStudents(a, undefined, prisma)).rejects.toBeInstanceOf(AuthorizationError);
      await expect(readStudentJourney(a, s.climber.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    }
  });
});

describe("المرحلة بجانب الاسم هي محطّة «الحاليّة» في رحلته", () => {
  it("مراقي والقاعدة والمُدَّكِر", async () => {
    const s = await scaffold();
    const phase = (ordinal: number, nameAr: string, fromSurah: number, toSurah: number, toAyah: number) =>
      prisma.stage.create({ data: { programId: s.maraqi.id, kind: StageKind.MAIN_STAGE, ordinal, nameAr, fromSurah, fromAyah: 1, toSurah, toAyah } });
    await phase(1, "م-أولى", 1, 78, 40);
    await phase(2, "م-ثانية", 77, 67, 30);
    await prisma.dailySession.create({ data: { studentId: s.climber.id, circleId: s.circle.id, date: new Date("2026-05-10"), hifzFromSurah: 78, hifzFromAyah: 1, hifzToSurah: 77, hifzToAyah: 9 } });
    const lesson = (ordinal: number, nameAr: string) => prisma.stage.create({ data: { programId: s.primer.id, kind: StageKind.LESSON, ordinal, nameAr } });
    const first = await lesson(1, "د-أول");
    await lesson(2, "د-ثانٍ");
    await prisma.stageProgress.create({ data: { studentId: s.reader.id, stageId: first.id, state: ProgressState.COMPLETED } });

    const admin = await actor(Role.SUPER_ADMIN);
    const stage = new Map((await listGamiStudents(admin, undefined, prisma)).map((r) => [r.id, r.stage]));
    expect(stage.get(s.climber.id)).toEqual({ kind: "NAME", name: "م-ثانية" });
    expect(stage.get(s.reader.id)).toEqual({ kind: "NAME", name: "د-ثانٍ" });
    expect(stage.get(s.hafiz.id)).toEqual({ kind: "STAGE", n: 3 });
    expect(stage.get(s.other.id)).toEqual({ kind: "PERMANENT" });
    const { roadmaps } = await readStudentJourney(admin, s.climber.id, prisma);
    expect(roadmaps.find((r) => r.programKey === "MARAQI")!.stations.find((x) => x.state === "CURRENT")!.label).toBe("م-ثانية");
  });
});

it("فتح الإدارة لرحلته لا يمنحه وساماً، وفتحه هو يمنحه كما كان", async () => {
  const { other } = await scaffold();
  await prisma.badgeDefinition.create({ data: { code: "KHATM", kind: "HIFZ_KHATM", category: "ACHIEVEMENT", nameAr: "و", descAr: "و" } });
  const seen = await readStudentJourney(await actor(Role.SUPER_ADMIN), other.id, prisma);
  expect(seen.badges.earned).toEqual([]);
  expect(await prisma.badgeGrant.count()).toBe(0);
  const own = await getMyJourney(other.userId, prisma);
  expect(own!.justAwarded).toEqual(["KHATM"]);
  expect(await prisma.badgeGrant.count()).toBe(1);
  expect(seen.roadmaps).toEqual(own!.roadmaps);
});
