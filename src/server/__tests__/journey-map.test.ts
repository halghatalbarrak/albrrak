import { MuddakirPhase, ProgramKey, Role, StageKind } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { AuthorizationError } from "../errors";
import { readJourneyMaps } from "../journey-map";
import { enrollInMuddakir } from "../muddakir-enrollment";
import { createCircle, createGuardianRelation, createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// خريطة «رحلتي»: محطّات المرحلة الحاليّة ونجومها، ومن يراها.
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const actor = async (...roles: Role[]) => ({ id: (await createUser(prisma, { roles })).id, roles });
const guardianOf = async (studentId: string) => {
  const g = await actor(Role.GUARDIAN);
  await prisma.guardianLink.create({ data: { guardianId: g.id, studentId, relationId: (await createGuardianRelation(prisma)).id } });
  return g;
};

/** مراقي: مرحلتان، وفي الأولى حزبان بأسمائهما. */
async function maraqi() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, program.id);
  const stage = (kind: StageKind, ordinal: number, nameAr: string, f: [number, number], t: [number, number]) =>
    prisma.stage.create({ data: { programId: program.id, kind, ordinal, nameAr, fromSurah: f[0], fromAyah: f[1], toSurah: t[0], toAyah: t[1] } });
  await stage(StageKind.MAIN_STAGE, 1, "المرحلة الأولى", [114, 1], [67, 1]);
  const h60 = await stage(StageKind.SUB_STAGE, 60, "الحزب 60", [87, 1], [114, 6]);
  const h59 = await stage(StageKind.SUB_STAGE, 59, "الحزب 59", [78, 1], [86, 17]);
  const { student, user } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  return { program, circle, student, user, h60, h59 };
}

async function hafiz() {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  const def: Record<string, unknown> = { newReps: 5, firstCleanReps: 3, yesterdayReps: 10, ribatWindowDays: { "1": 20, "2": 15, "3": 10 }, reviewCycleDays: 7, tracks: [1, 2, 3], stageJuzCount: 5 };
  await prisma.setting.createMany({ data: Object.entries(def).map(([key, value]) => ({ programId: mud.id, key, value: value as never })) });
  await seedHizbBoundaries(prisma);
  await seedMushafFaces(prisma);
  const { user, student } = await createStudent(prisma);
  await enrollInMuddakir({ studentId: student.id, actorId: user.id });
  await prisma.muddakirProfile.update({ where: { studentId: student.id }, data: { phase: MuddakirPhase.MEMORIZE, currentStageId: "1" } });
  return { user, student };
}

describe("من يرى الخريطة", () => {
  it("الطالب ووليّه ومعلّم حلقته والإدارة، ولا أحد سواهم", async () => {
    const { student, user, circle } = await maraqi();
    const teacher = await actor(Role.TEACHER);
    await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
    for (const a of [teacher, await guardianOf(student.id), await actor(Role.SUPER_ADMIN), await actor(Role.CIRCLE_MANAGER), { id: user.id, roles: [Role.STUDENT] }])
      expect(await readJourneyMaps(a, student.id)).toHaveLength(1);
    expect(await readJourneyMaps({ id: user.id, roles: [Role.STUDENT] }, "me")).toHaveLength(1);
    for (const role of [Role.TEACHER, Role.GUARDIAN, Role.STUDENT, Role.DONOR, Role.SELLER]) {
      const a = await actor(role);
      await expect(readJourneyMaps(a, student.id)).rejects.toBeInstanceOf(AuthorizationError);
      await expect(readJourneyMaps(a, "me")).rejects.toBeInstanceOf(AuthorizationError);
    }
  });

  it("وليّ الأمر لا يطّلع على المُدَّكِر، والحافظ ومشرفه يريانه", async () => {
    const { student, user } = await hafiz();
    expect(await readJourneyMaps(await guardianOf(student.id), student.id)).toEqual([]);
    expect((await readJourneyMaps({ id: user.id, roles: [Role.STUDENT] }, "me")).map((m) => m.program)).toEqual([ProgramKey.MUDDAKIR]);
    const sup = await actor(Role.ARIF);
    await prisma.muddakirSupervision.create({ data: { supervisorId: sup.id, studentId: student.id } });
    expect(await readJourneyMaps(sup, student.id)).toHaveLength(1);
  });
});

describe("محطّات مراقي", () => {
  it("المنجز بنجوم آخر حصاد، والحاليّة، والمقفلة، وبلا رقم حزب", async () => {
    const { student, user, circle, h60 } = await maraqi();
    const me = { id: user.id, roles: [Role.STUDENT] };
    const states = async () => (await readJourneyMaps(me, "me"))[0]!.stations.map((s) => [s.state, s.stars]);
    expect(await states()).toEqual([["CURRENT", 0], ["LOCKED", 0], ["LOCKED", 0]]);
    await prisma.dailySession.create({ data: { studentId: student.id, circleId: circle.id, date: new Date("2026-05-03"), hifzFromSurah: 114, hifzFromAyah: 1, hifzToSurah: 87, hifzToAyah: 19 } });
    expect(await states()).toEqual([["DONE", 0], ["CURRENT", 0], ["LOCKED", 0]]); // لم يُختبر
    for (const [attemptNo, result] of [[1, "FAIL"], [2, "EXCELLENT"]] as const)
      await prisma.hasad.create({ data: { studentId: student.id, stageId: h60.id, reciterId: user.id, fromSurah: 87, fromAyah: 1, toSurah: 114, toAyah: 6, attemptNo, result, conductedAt: new Date(`2026-05-0${attemptNo + 3}`) } });
    expect(await states()).toEqual([["DONE", 3], ["CURRENT", 0], ["LOCKED", 0]]);
    const [map] = await readJourneyMaps(me, "me");
    expect(map).toMatchObject({ program: "MARAQI", stage: "المرحلة الأولى" });
    expect(map!.stations[0]!.span!.to).toEqual({ surah: 87, ayah: 19 });
    expect(JSON.stringify(map)).not.toMatch(/حزب|hizb/i);
  });
});

describe("محطّات المُدَّكِر", () => {
  it("أحزاب المرحلة بصفحاتها، والأولى حاليّة بتقدّمها، والنجوم لما سُمع وحده", async () => {
    const { user } = await hafiz();
    const [map] = await readJourneyMaps({ id: user.id, roles: [Role.STUDENT] }, "me");
    expect(map!.stageNo).toBe(1);
    expect(map!.stations).toHaveLength(10);
    expect(map!.stations.map((s) => s.state)).toEqual(["CURRENT", ...Array(9).fill("LOCKED")]);
    expect(map!.stations[0]).toMatchObject({ stars: 0, pages: [1, expect.any(Number)], span: { from: { surah: 1, ayah: 1 } }, progress: { done: 0 } });
    for (const [i, s] of map!.stations.entries()) if (i) expect(s.pages![0]).toBe(map!.stations[i - 1]!.pages![1] + 1);
    expect(JSON.stringify(map)).not.toMatch(/حزب|hizb/i);
  });
});
