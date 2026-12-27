import { MuddakirPhase, ProgramKey, ProgressState, Role, StageKind } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { AuthorizationError } from "../errors";
import { listGuardedStudents } from "../market";
import { countGamiStudents, listGamiStudents, readStudentJourney } from "../gamification/students";
import { getMyJourney } from "../gamification/journey";
import { split, starsOf } from "../gamification/map";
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

  it("مدير برنامج مُدَّكِر حفّاظه، ومشرفه من يشرف عليهم وحدهم، ولو طلب وضعاً آخر", async () => {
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

  it("المعلّم طلاب حلقاته وحدهم، ووليّ الأمر أبناؤه وحدهم، مشاهدةً بلا منح", async () => {
    const s = await scaffold();
    const teacher = await actor(Role.TEACHER), guardian = await actor(Role.GUARDIAN), elsewhere = await actor(Role.TEACHER);
    await prisma.circleTeacher.create({ data: { circleId: s.circle.id, teacherId: teacher.id } });
    await prisma.circleTeacher.create({ data: { circleId: s.circle.id, teacherId: elsewhere.id, endedAt: new Date() } });
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: s.climber.id, status: "ACTIVE" } });
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: s.reader.id, status: "UNLINKED" } });
    expect(ids(await listGamiStudents(teacher, "circles", prisma))).toEqual(ids([s.climber, s.reader]));
    await expect(countGamiStudents(teacher, "muddakir", prisma)).rejects.toBeInstanceOf(AuthorizationError);
    expect(await listGamiStudents(elsewhere, undefined, prisma)).toEqual([]);
    await expect(readStudentJourney(teacher, s.reader.id, prisma)).resolves.toMatchObject({ justAwarded: [] });
    await expect(readStudentJourney(guardian, s.climber.id, prisma)).resolves.toMatchObject({ justAwarded: [] });
    for (const [who, id] of [[teacher, s.hafiz.id], [elsewhere, s.climber.id], [guardian, s.reader.id], [guardian, s.hafiz.id]] as const) await expect(readStudentJourney(who, id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(listGamiStudents(guardian, undefined, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    expect(await prisma.badgeGrant.count()).toBe(0);
  });

  it("الحافظ: رحلته لا يراها وليّه، ومن خرج من مُدَّكِر إلى حلقةٍ يرى رحلته في حلقته وحدها", async () => {
    const s = await scaffold();
    const guardian = await actor(Role.GUARDIAN);
    for (const x of [s.hafiz, s.climber]) await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: x.id, status: "ACTIVE" } });
    await expect(readStudentJourney(guardian, s.hafiz.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    expect((await listGuardedStudents(guardian.id, prisma)).filter((x) => x.hafiz).map((x) => x.studentId)).toEqual([s.hafiz.id]);
    await expect(readStudentJourney(await actor(Role.SUPER_ADMIN), s.hafiz.id, prisma)).resolves.toMatchObject({ justAwarded: [] });
    await prisma.enrollment.updateMany({ where: { studentId: s.hafiz.id }, data: { endedAt: new Date() } });
    await prisma.enrollment.create({ data: { studentId: s.hafiz.id, circleId: s.circle.id, programId: s.maraqi.id } });
    const view = await readStudentJourney(guardian, s.hafiz.id, prisma);
    expect([...view.maps, ...view.roadmaps].map((x) => x.programKey)).not.toContain(ProgramKey.MUDDAKIR);
  });

  it("وليّ الأمر والطالب والمانح: 403", async () => {
    const s = await scaffold();
    for (const role of [Role.GUARDIAN, Role.STUDENT, Role.DONOR, Role.RECITER]) {
      const a = await actor(role);
      await expect(listGamiStudents(a, undefined, prisma)).rejects.toBeInstanceOf(AuthorizationError);
      await expect(readStudentJourney(a, s.climber.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    }
  });
});

describe("المرحلة بجانب الاسم هي محطّة «الحاليّة» في رحلته", () => {
  it("مراقي والقاعدة ومُدَّكِر", async () => {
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

describe("خريطة المرحلة", () => {
  it("التقسيم متقاربٌ بلا سقوطٍ ولا تكرار، والنجوم من نسبة الإتقان", () => {
    const rows = Array.from({ length: 101 }, (_, i) => i);
    expect(split(rows).flat()).toEqual(rows);
    expect(split(rows)).toHaveLength(24);
    expect(new Set(split(rows).map((g) => g.length))).toEqual(new Set([4, 5]));
    expect(split([1, 2])).toEqual([[1], [2]]);
    expect([starsOf(4, 4), starsOf(2, 4), starsOf(1, 4), starsOf(0, 0)]).toEqual([3, 2, 1, null]);
  });

  it("مراقي: محطّات مساره بحدودها، بالتسكين والجلسات، ونقاط البنود بقيمها", async () => {
    const s = await scaffold();
    await prisma.stage.create({ data: { programId: s.maraqi.id, kind: StageKind.MAIN_STAGE, ordinal: 1, nameAr: "م-أولى", fromSurah: 1, fromAyah: 1, toSurah: 111, toAyah: 5 } });
    const track = await prisma.track.create({ data: { programId: s.maraqi.id, nameAr: "مسار", ordinal: 1, linesPerDay: 3 } });
    for (const [i, [surah, end]] of ([[1, 7], [114, 6], [113, 5], [112, 4], [111, 5], [110, 3]] as const).entries()) await prisma.trackUnit.create({ data: { trackId: track.id, unitNo: i + 1, startSurah: surah, startAyah: 1, endSurah: surah, endAyah: end } });
    const admin = await actor(Role.SUPER_ADMIN);
    const view = async () => (await readStudentJourney(admin, s.climber.id, prisma));
    const fresh = await view();
    expect(fresh.started).toBe(false);
    expect(fresh.maps).toHaveLength(1);
    expect(fresh.maps[0]!.stations.map((x) => x.state)).toEqual(["CURRENT", "LOCKED", "LOCKED", "LOCKED", "LOCKED"]); // بلا وحدة المرحلة التالية

    await prisma.trackAssignment.create({ data: { studentId: s.climber.id, trackId: track.id } });
    await prisma.maraqiPlacement.create({ data: { studentId: s.climber.id, reachedSurah: 114, reachedAyah: 6 } });
    await prisma.dailySession.create({ data: { studentId: s.climber.id, circleId: s.circle.id, date: new Date("2026-05-10"), hifzFromSurah: 113, hifzFromAyah: 1, hifzToSurah: 113, hifzToAyah: 5, hifzMastered: true, hifzAttempts: 1 } });
    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 7, grantSource: "AUTO" } });
    await prisma.autoGrantRule.create({ data: { pointItemId: item.id, eventType: "HIFZ_DONE" } });
    const later = await view();
    expect(later.started).toBe(true);
    expect(later.maps[0]!.stations.map((x) => [x.state, x.stars])).toEqual([["DONE", null], ["DONE", null], ["DONE", 3], ["CURRENT", null], ["LOCKED", null]]);
    expect(later.maps[0]!.stations[3]!.range).toEqual({ fromSurah: 112, fromAyah: 1, toSurah: 112, toAyah: 4 });
    expect(later.today.points).toEqual([{ nameAr: "بند", value: 7 }, { nameAr: "حصاد الحزب", value: 100 }, { nameAr: "حصاد المرحلة", value: 100 }]);
  });
});
