import { ProgramKey, ProgressState, Role, StageKind, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { makkahDayDate } from "@/lib/makkah-day";
import { getStudentPosition, recordHifz } from "../daily-session";
import { recordHasad } from "../hasad";
import { drawStudent, getDraw, getLotFaces, listDrawCircles, recordDrawHasad, returnLot, startCycle } from "../hasad-draw";
import { getHasadOverview, getStageFaces } from "../hasad-overview";
import { getHasadSettings, setHasadSettings } from "../hasad-settings";
import { maraqiFrontierKey } from "../maraqi-phase";
import { maraqiKey } from "@/lib/maraqi-order";
import { recordStageExam } from "../stage-exam";
import { decideStageTransition, listPendingStageTransitions } from "../stage-transition";
import { getStudentWeaknessMap } from "../weakness-map";
import { AuthorizationError, ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createProgram, createStudent, createUser, seedMushafFaces } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const daysAgo = (n: number) => makkahDayDate(new Date(Date.now() - n * 86_400_000));

async function scaffold(students = 1) {
  await seedMushafFaces(prisma);
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const main = await prisma.stage.create({
    data: { programId: program.id, kind: StageKind.MAIN_STAGE, ordinal: 1, nameAr: "الأولى", fromSurah: 114, fromAyah: 1, toSurah: 46, toAyah: 35 },
  });
  const sub = (ordinal: number, hizb: number, fs: number, fa: number, ts: number, ta: number) => prisma.stage.create({
    data: { programId: program.id, kind: StageKind.SUB_STAGE, ordinal, nameAr: `ح${hizb}`, parentId: main.id, hizbNumber: hizb, fromSurah: fs, fromAyah: fa, toSurah: ts, toAyah: ta },
  });
  const h60 = await sub(1, 60, 87, 1, 114, 6);
  const h59 = await sub(2, 59, 78, 1, 86, 17);
  const h58 = await sub(3, 58, 72, 1, 77, 50);
  const circle = await prisma.circle.create({ data: { nameAr: "حلقة", timeSlot: "MAGHRIB", gender: "MALE", programId: program.id } });
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
  const ids: string[] = [];
  for (let i = 0; i < students; i++) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
    await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
    ids.push(student.id);
  }
  const reciter = await createUser(prisma, { roles: [Role.RECITER] });
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const hifz = (studentId: string, day: number, fromSurah: number, toSurah: number, toAyah: number, mastered = true) =>
    recordHifz({ studentId, teacherId: teacher.id, date: daysAgo(day), fromSurah, fromAyah: 1, toSurah, toAyah, attempts: 1, mastered }, prisma);
  const state = async (studentId: string, stageId: string) => (await prisma.stageProgress.findUnique({ where: { studentId_stageId: { studentId, stageId } } }))?.state ?? null;
  return { main, h60, h59, h58, circle, teacher, student: ids[0], ids, reciter, manager, hifz, state };
}

describe("الحصاد التلقائيّ", () => {
  it("إتمام الحزب بحفظٍ متقن يجدوله؛ وغير المتقن والناقص لا", async () => {
    const s = await scaffold();
    await s.hifz(s.student, 5, 88, 114, 6);
    expect(await s.state(s.student, s.h60.id)).toBeNull(); // بقيت الأعلى
    await s.hifz(s.student, 4, 87, 87, 19, false);
    expect(await s.state(s.student, s.h60.id)).toBeNull();
    await s.hifz(s.student, 3, 87, 87, 19);
    expect(await s.state(s.student, s.h60.id)).toBe(ProgressState.AWAITING_HASAD);
    expect(await s.state(s.student, s.h59.id)).toBeNull();
  });

  it("إتمام كلّ جزء: لا يُجدوَل حزبٌ وحده، ثمّ يُجدوَل الاثنان", async () => {
    const s = await scaffold();
    await setHasadSettings({ id: s.manager.id, roles: [Role.CIRCLE_MANAGER] }, { event: "JUZ" }, prisma);
    await s.hifz(s.student, 5, 87, 114, 6);
    expect(await s.state(s.student, s.h60.id)).toBeNull();
    await s.hifz(s.student, 4, 78, 86, 17);
    expect([await s.state(s.student, s.h60.id), await s.state(s.student, s.h59.id)]).toEqual(["AWAITING_HASAD", "AWAITING_HASAD"]);
  });

  it("الإعدادات: المدير وحده، والقيم المختلّة تُرفض", async () => {
    const s = await scaffold();
    const boss = { id: s.manager.id, roles: [Role.CIRCLE_MANAGER] };
    await expect(setHasadSettings({ id: s.teacher.id, roles: [Role.TEACHER] }, { event: "JUZ" }, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(setHasadSettings(boss, { max: [3, 1, 5] }, prisma)).rejects.toBeInstanceOf(ValidationError);
    await setHasadSettings(boss, { drawFaces: 3 }, prisma);
    expect(await getHasadSettings(prisma)).toMatchObject({ drawFaces: 3, event: "HIZB", max: [1, 3, 5] });
  });
});

describe("قرار ما بعد الحصاد", () => {
  it("يستمر: ينتقل الحزب ويُحفظ القرار", async () => {
    const s = await scaffold();
    await s.hifz(s.student, 3, 87, 114, 6);
    await recordHasad({ studentId: s.student, stageId: s.h60.id, reciterId: s.reciter.id, errors: [], decision: { decision: "CONTINUE" } }, prisma);
    expect(await s.state(s.student, s.h60.id)).toBe(ProgressState.COMPLETED);
    expect(await prisma.hasad.findFirstOrThrow()).toMatchObject({ decision: "CONTINUE", restartFrom: null });
  });

  it("يبدأ من بداية المقطع: لا انتقال ولو نجح، والموضع يرجع، ويُبلَّغ وليّ الأمر، ويُجدوَل ثانيةً حين يُتمّه", async () => {
    const s = await scaffold();
    await s.hifz(s.student, 6, 87, 114, 6);
    await recordHasad({ studentId: s.student, stageId: s.h60.id, reciterId: s.reciter.id, errors: [], decision: { decision: "CONTINUE" } }, prisma);
    await s.hifz(s.student, 5, 78, 86, 17);
    await recordHasad({
      studentId: s.student, stageId: s.h59.id, reciterId: s.reciter.id,
      errors: [{ pageNo: 582, errorType: "WORD", surah: 78, ayah: 3 }], decision: { decision: "RESTART", restartFrom: "SEGMENT" },
    }, prisma);

    expect(await s.state(s.student, s.h60.id)).toBe(ProgressState.COMPLETED); // ما قبله لا يُمَسّ
    expect(await s.state(s.student, s.h59.id)).toBe(ProgressState.IN_PROGRESS);
    expect(await maraqiFrontierKey(prisma, s.student)).toBe(maraqiKey(86, 1) - 1);
    expect(await prisma.maraqiPlacement.findUniqueOrThrow({ where: { studentId: s.student } })).toMatchObject({ reachedSurah: 87, reachedAyah: 19 });
    expect((await getStudentPosition(s.student, prisma)).current?.stageId).toBe(s.h59.id);
    expect(await prisma.guardianMessage.count({ where: { studentId: s.student, kind: "HASAD_RESTART" } })).toBe(1);
    expect((await getStudentWeaknessMap(s.student, prisma)).totalErrors).toBe(1);
    expect(await prisma.dailySession.count({ where: { studentId: s.student } })).toBe(2); // السجلّ باقٍ

    await s.hifz(s.student, 0, 78, 86, 17);
    expect(await s.state(s.student, s.h59.id)).toBe(ProgressState.AWAITING_HASAD);
  });

  it("الإعادة تُسقط إلزام إعادة مقطعٍ رسب فيه قبلها", async () => {
    const s = await scaffold();
    await s.hifz(s.student, 6, 87, 114, 6);
    await s.hifz(s.student, 5, 86, 86, 17, false);
    await recordHasad({ studentId: s.student, stageId: s.h60.id, reciterId: s.reciter.id, errors: [], decision: { decision: "RESTART", restartFrom: "SEGMENT" } }, prisma);
    await s.hifz(s.student, 0, 114, 114, 6);
    expect(await maraqiFrontierKey(prisma, s.student)).toBe(maraqiKey(114, 6));
  });
});

describe("حصاد المرحلة", () => {
  async function ready() {
    const s = await scaffold();
    for (const h of [s.h60, s.h59, s.h58]) await prisma.stageProgress.create({ data: { studentId: s.student, stageId: h.id, state: ProgressState.COMPLETED } });
    await prisma.dailySession.create({ data: { studentId: s.student, circleId: s.circle.id, date: new Date(`${daysAgo(9)}T00:00:00Z`), hifzFromSurah: 72, hifzFromAyah: 1, hifzToSurah: 72, hifzToAyah: 28, hifzMastered: true } });
    const past = new Date(`${daysAgo(8)}T00:00:00Z`);
    await prisma.stageExamLeave.create({ data: { studentId: s.student, mainStageId: s.main.id, startedOn: past, baseEndsOn: past, effectiveEndsOn: past } });
    const err = { pageNo: 582, errorType: "WORD" as const, surah: 78, ayah: 3 };
    const exam = (decision: Parameters<typeof recordStageExam>[0]["decision"]) => recordStageExam({
      studentId: s.student, mainStageId: s.main.id, examinerId: s.reciter.id, startedOn: daysAgo(0), decision,
      hizbs: [{ stageId: s.h60.id, errors: [] }, { stageId: s.h59.id, errors: [err] }, { stageId: s.h58.id, errors: [] }],
    }, prisma);
    return { ...s, exam };
  }

  it("الجاهز يظهر بأوجه أحزابه، والمعلّم لا يبدأ", async () => {
    const s = await ready();
    const mine = await getHasadOverview({ id: s.reciter.id, roles: [Role.RECITER] }, prisma);
    expect(mine.stage).toMatchObject([{ studentId: s.student, state: "READY", canStart: true }]);
    expect((await getHasadOverview({ id: s.teacher.id, roles: [Role.TEACHER] }, prisma)).stage).toEqual([]);
    const faces = await getStageFaces(s.reciter.id, s.student, s.main.id, prisma);
    expect(faces.map((f) => f.label)).toEqual(["ح60", "ح59", "ح58"]);
    expect(faces.every((f) => f.pages.length > 0)).toBe(true);
  });

  it("يبدأ من الحزب الأكثر أخطاءً: لا يُنفَّذ حتى يعتمده المدير، ثمّ يرجع بلا انتقال", async () => {
    const s = await ready();
    const out = await s.exam({ decision: "RESTART", restartFrom: "WORST_HIZB" });
    expect(await s.state(s.student, s.h59.id)).toBe(ProgressState.COMPLETED);
    expect((await listPendingStageTransitions(prisma))[0].restartAt).toEqual({ surah: 86, ayah: 1 });

    const res = await decideStageTransition({ approvalId: out.approvalId!, decidedBy: s.manager.id, decision: "APPROVED" }, prisma);
    expect(res.transitioned).toBe(false);
    expect(await s.state(s.student, s.main.id)).toBeNull();
    expect([await s.state(s.student, s.h60.id), await s.state(s.student, s.h59.id), await s.state(s.student, s.h58.id)]).toEqual(["COMPLETED", "IN_PROGRESS", "IN_PROGRESS"]);
    expect(await prisma.stageExamLeave.count()).toBe(0); // إجازةٌ جديدة حين يبلغ الحدّ ثانيةً
  });

  it("يستمر: الاعتماد ينقله، ولا يبقى في قائمة الجاهزين", async () => {
    const s = await ready();
    const out = await s.exam({ decision: "CONTINUE" });
    await decideStageTransition({ approvalId: out.approvalId!, decidedBy: s.manager.id, decision: "APPROVED" }, prisma);
    expect(await s.state(s.student, s.main.id)).toBe(ProgressState.COMPLETED);
    expect((await getHasadOverview({ id: s.reciter.id, roles: [Role.RECITER] }, prisma)).stage).toEqual([]);
  });
});

describe("القرعة", () => {
  const actor = (u: { id: string }, role: Role) => ({ id: u.id, roles: [role] });
  async function drawScaffold() {
    const s = await scaffold(4);
    for (const id of s.ids.slice(0, 3)) await s.hifz(id, 3, 90, 114, 6); // الرابع بلا محفوظ
    return { ...s, r: actor(s.reciter, Role.RECITER), m: actor(s.manager, Role.CIRCLE_MANAGER), t: actor(s.teacher, Role.TEACHER) };
  }

  it("لا يتكرّر أحدٌ حتى يُسحب الجميع، ثمّ دورةٌ جديدة؛ ومن لا محفوظ له لا يدخل", async () => {
    const s = await drawScaffold();
    const round = async () => [(await drawStudent(s.r, s.circle.id, prisma)).studentId, (await drawStudent(s.r, s.circle.id, prisma)).studentId, (await drawStudent(s.r, s.circle.id, prisma)).studentId].sort();
    const all = s.ids.slice(0, 3).sort();
    expect(await round()).toEqual(all);
    expect((await getDraw(s.r, s.circle.id, prisma)).cycle).toBe(2);
    expect(await round()).toEqual(all);
    expect(await prisma.drawLot.count({ where: { cycle: 2 } })).toBe(3);
  });

  it("سحبان متزامنان لا يختاران الطالب نفسه", async () => {
    const s = await drawScaffold();
    const lots = await Promise.all([drawStudent(s.r, s.circle.id, prisma), drawStudent(s.m, s.circle.id, prisma)]);
    expect(lots[0].studentId).not.toBe(lots[1].studentId);
  });

  it("«غائب — أعِده» يُرجعه، و«دورة جديدة» للمدير وحده", async () => {
    const s = await drawScaffold();
    const lot = await drawStudent(s.t, s.circle.id, prisma);
    await returnLot(s.t, lot.lotId, prisma);
    expect(await getDraw(s.t, s.circle.id, prisma)).toMatchObject({ cycle: 1, current: null });
    expect((await getDraw(s.t, s.circle.id, prisma)).students.some((x) => x.drawn)).toBe(false);
    await expect(returnLot(s.t, lot.lotId, prisma)).rejects.toBeInstanceOf(ValidationError);
    await drawStudent(s.t, s.circle.id, prisma);
    await expect(startCycle(s.t, s.circle.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    expect(await startCycle(s.m, s.circle.id, prisma)).toBe(2);
    expect((await getDraw(s.m, s.circle.id, prisma)).students.some((x) => x.drawn)).toBe(false);
  });

  it("معلّمٌ من خارج الحلقة لا يرى قرعتها، ومعلّمها لا يحصد طالبه", async () => {
    const s = await drawScaffold();
    const other = actor(await createUser(prisma, { roles: [Role.TEACHER] }), Role.TEACHER);
    expect(await listDrawCircles(other, prisma)).toEqual([]);
    await expect(drawStudent(other, s.circle.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    const lot = await drawStudent(s.t, s.circle.id, prisma);
    expect((await getDraw(s.t, s.circle.id, prisma)).current?.canStart).toBe(false);
    await expect(getLotFaces({ id: s.teacher.id, roles: [Role.TEACHER, Role.RECITER] }, lot.lotId, prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("الأوجه من محفوظه وثابتة، والحصاد مرّةً واحدة ولا ينقل حزباً", async () => {
    const s = await drawScaffold();
    const lot = await drawStudent(s.r, s.circle.id, prisma);
    const pages = await getLotFaces(s.r, lot.lotId, prisma);
    expect(pages).toHaveLength(5);
    expect(pages.every((p) => p === 1 || p >= 594)).toBe(true); // حتى البلد
    expect(await getLotFaces(s.r, lot.lotId, prisma)).toEqual(pages);
    const args = { lotId: lot.lotId, errors: [], hesitations: [], decision: { decision: "CONTINUE" as const } };
    await expect(recordDrawHasad(s.r, { ...args, hesitations: [{ faceNo: 300 }] }, prisma)).rejects.toBeInstanceOf(ValidationError);
    expect((await recordDrawHasad(s.r, args, prisma)).rank).toBe("EXCELLENT");
    expect((await getDraw(s.r, s.circle.id, prisma)).current?.result).toEqual({ rank: "EXCELLENT", decision: "CONTINUE" });
    await expect(recordDrawHasad(s.r, args, prisma)).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.stageProgress.count({ where: { studentId: lot.studentId, state: ProgressState.COMPLETED } })).toBe(0);
  });
});
