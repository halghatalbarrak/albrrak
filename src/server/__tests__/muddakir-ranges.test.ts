import { MuddakirDayStatus, MuddakirFaceState as F, ProgramKey } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { FaceRange } from "@/lib/muddakir";
import { estimateKhatmDate } from "../estimate-khatm";
import { todayPlan } from "../muddakir-day";
import { enrollInMuddakir } from "../muddakir-enrollment";
import { ingestEvents } from "../muddakir-events";
import { getHafizPosition, setHafizPosition, setStartPosition } from "../muddakir-position";
import { getStageProgress, recordStageRecitation } from "../muddakir-stages";
import { getHafizTodayView } from "../muddakir-today-view";
import { linkingAyahForLastPage } from "../mushaf-lines";
import { createCircle, createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// المحفوظ نطاقاتٌ لا «آخر وجه» (§١). الحالة: «من الناس»، ق–الناس (٥١٨–٦٠٤) ثمّ الأحقاف ٦ إلى الوجه
// الثاني من محمد (٥٠٣–٥٠٨)، وبقي باقي محمد والفتح والحجرات (٥٠٩–٥١٧).

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-13T09:00:00Z"); // أربعاء
const next = (n: number, h = 9) => new Date(NOW.getTime() + n * 86_400_000 + (h - 9) * 3_600_000);
const iso = (t: Date) => t.toISOString().slice(0, 10);
const dval = (s: string) => new Date(`${s}T00:00:00Z`);
const seq1 = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const REAL: FaceRange[] = [[518, 604], [503, 508]];

let seq = 0;
async function scaffold(track = 3) {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  const def = { stageJuzCount: 5, tracks: [1, 2, 3], newReps: 5, firstCleanReps: 3, yesterdayReps: 10, ribatWindowDays: { "1": 20, "2": 15, "3": 10 }, reviewCycleDays: 7, treatmentLineReps: 3, treatmentCleanSessions: 3, weakFaceThreshold: null, meetingDay: "WEDNESDAY", maxHafizPerSupervisor: 4, monthlyExcuseLimit: null };
  await prisma.setting.createMany({ data: Object.entries(def).map(([key, value]) => ({ programId: mud.id, key, value: value as never })) });
  await seedMushafFaces(prisma);
  await seedHizbBoundaries(prisma);
  const other = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, other.id);
  const { user, student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: other.id } });
  await enrollInMuddakir({ studentId: student.id, actorId: user.id });
  await prisma.muddakirProfile.update({ where: { studentId: student.id }, data: { track } });
  return { id: student.id, userId: user.id, manager: await createUser(prisma) };
}
type S = Awaited<ReturnType<typeof scaffold>>;
const recite = (s: S, page: number, when: Date) => ingestEvents({
  actorUserId: s.userId,
  events: Array.from({ length: 5 }, (_, i) => ({ clientEventId: `r${++seq}`, type: "NEW_REP", occurredAt: new Date(when.getTime() + i * 1000).toISOString(), payload: { page } })),
}, prisma, new Date(when.getTime() + 60_000));
const place = (s: S, page: number, memorized: FaceRange[] | undefined, when = next(0, 8), certifyPrevious = false) =>
  setHafizPosition({ studentId: s.id, page, fromNas: true, memorized, certifyPrevious, actorId: s.manager.id }, prisma, when);
const pagesIn = async (s: S, state: F) => (await prisma.muddakirFace.findMany({ where: { studentId: s.id, state }, orderBy: { page: "asc" } })).map((f) => f.page);
const plan = (s: S, when = NOW) => todayPlan(s.id, iso(when), prisma, when);
const know = (s: S, a: number, b: number) => prisma.muddakirFace.createMany({ data: seq1(a, b).map((page) => ({ studentId: s.id, page, state: F.IN_REVIEW })) });
const complete = (s: S, n: number) => prisma.muddakirDay.create({ data: { studentId: s.id, dayDate: dval(iso(next(n))), status: MuddakirDayStatus.COMPLETE, completedAt: next(n) } });
async function pass(s: S) {
  const examiner = await createUser(prisma, { roles: ["RECITER"] });
  return recordStageRecitation({ examinerUserId: examiner.id, studentId: s.id, passed: true }, prisma, NOW);
}

describe("الحالة الحقيقيّة", () => {
  it("الضبط: المحفوظ كلّه في المراجعة، والورد والرابطة والمرحلة من ٥٠٩", async () => {
    const s = await scaffold();
    await complete(s, -1);
    expect(await place(s, 509, REAL)).toMatchObject({ to: 509, stage: 6, certified: [] });
    expect(await pagesIn(s, F.IN_REVIEW)).toEqual([...seq1(503, 508), ...seq1(518, 604)]);
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual([]);
    const v = await getHafizTodayView(s.id, prisma, NOW);
    expect(v.plan.newFaces).toEqual([509, 510, 511]);
    expect(v.plan.linkingAyah).toEqual(await linkingAyahForLastPage(511, prisma));
    expect(v.stage).toMatchObject({ number: 6, currentPage: 509, faceInStage: 94, stageTotal: 102 });
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 6, memorized: 93, total: 102, ready: false, nextStage: 5, left: [[509, 517]] });
    expect(await getHafizPosition(s.id, prisma)).toMatchObject({ page: 509, fromNas: true, memorized: [[503, 508], [518, 604]] });
    const week = await Promise.all(seq1(0, 6).map(async (n) => (await plan(s, next(n))).reviewSlice));
    expect(week.flat().sort((a, b) => a - b)).toEqual([...seq1(503, 508), ...seq1(518, 604)]);
  }, 60_000);

  it("يوماً بيوم: يسدّ الفجوة ويتخطّى ق–الناس، ثمّ سرد السادسة، ثمّ أوّل الخامسة", async () => {
    const s = await scaffold();
    await complete(s, -1);
    await place(s, 509, REAL);
    for (const [day, faces] of [[509, 510, 511], [512, 513, 514], [515, 516, 517]].entries()) {
      expect((await plan(s, next(day))).newFaces).toEqual(faces);
      for (const [i, p] of faces.entries()) await recite(s, p, next(day, 9 + i));
      await prisma.muddakirDay.upsert({ where: { studentId_dayDate: { studentId: s.id, dayDate: dval(iso(next(day))) } }, update: { status: MuddakirDayStatus.COMPLETE }, create: { studentId: s.id, dayDate: dval(iso(next(day))), status: MuddakirDayStatus.COMPLETE } });
    }
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 6, memorized: 102, ready: true, awaitingFinal: false, left: [] });
    expect(await plan(s, next(3))).toMatchObject({ newFaces: [402, 403, 404], yesterday: [515, 516, 517] });
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual(seq1(509, 517)); // الربط للحديث وحده
    expect(await pass(s)).toMatchObject({ kind: "STAGE", stage: 6, nextStage: 5 });
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 5, memorized: 0, nextStage: 4 });
  }, 60_000);

  it("الختمة: الباقي ٥١١ وجهاً لا ٥٠٢، والحصّة لا تعبر الفجوة", async () => {
    const s = await scaffold();
    await place(s, 509, REAL);
    await prisma.muddakirDay.createMany({ data: seq1(1, 20).map((n) => ({ studentId: s.id, dayDate: dval(iso(next(-n))), status: MuddakirDayStatus.COMPLETE })) });
    expect(await estimateKhatmDate(s.id, NOW)).toMatchObject({ kind: "DATE", remainingUnits: 511 });
  });
});

describe("الفجوات", () => {
  it("من وسطها: إلى آخرها، ثمّ أوّلها، قبل المرحلة التالية", async () => {
    const s = await scaffold();
    await complete(s, -1);
    await place(s, 516, REAL);
    expect((await plan(s)).newFaces).toEqual([516, 517]);
    await recite(s, 516, NOW); await recite(s, 517, next(0, 10));
    expect((await plan(s, next(1))).newFaces).toEqual([509, 510, 511]);
  });

  it("ناقصٌ في مرحلةٍ سابقة يأتي في آخر المسار، ولا سردَ ختاميّاً قبله", async () => {
    const s = await scaffold();
    await place(s, 1, [[2, 508], [518, 604]]);
    await know(s, 1, 1);
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 1, ready: true, nextStage: 6 });
    expect(await pass(s)).toMatchObject({ kind: "STAGE", stage: 1, nextStage: 6 });
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 6, ready: false, awaitingFinal: false, left: [[509, 517]] });
    await know(s, 509, 517);
    expect(await pass(s)).toMatchObject({ kind: "STAGE", stage: 6, nextStage: null });
    expect((await getStageProgress(s.id, prisma)).awaitingFinal).toBe(true);
  }, 60_000);

  it("الاعتماد للمراحل المحفوظة كاملةً وحدها", async () => {
    const s = await scaffold();
    expect(await place(s, 509, [...REAL, [402, 502], [202, 300]], undefined, true)).toMatchObject({ certified: [5] });
  });
});

describe("لا حذف ولا تغيير لمن ضُبط قبلُ", () => {
  it("بلا نطاقات: يكمل من أبعد محفوظه كما كان", async () => {
    const s = await scaffold();
    await complete(s, -1);
    await place(s, 520, undefined); // ضبطٌ قديم: ما قبله في اتجاهه محفوظ
    expect(await getHafizPosition(s.id, prisma)).toMatchObject({ page: 520, memorized: [[503, 519]] });
    expect((await plan(s)).newFaces).toEqual([520, 521, 522]);
  });

  it("إعادة الضبط تغيّر الحالات وحدها: التاريخ والأحداث باقية", async () => {
    const s = await scaffold();
    await place(s, 509, REAL);
    await recite(s, 509, NOW);
    const [events, faces] = [await prisma.muddakirEvent.count(), await prisma.muddakirFace.count()];
    await place(s, 509, [[518, 604]], next(1));
    expect(await pagesIn(s, F.NEW)).toEqual(seq1(503, 509));
    expect(await prisma.muddakirEvent.count()).toBe(events);
    expect(await prisma.muddakirFace.count()).toBe(faces);
    expect((await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: s.id, page: 509 } })).firstMemorizedOn).toEqual(dval(iso(NOW)));
  });

  it("يُرفض بلا أثر: نطاقٌ معكوس أو خارج المصحف، وبدايةٌ داخل المحفوظ", async () => {
    const s = await scaffold();
    for (const bad of [[[508, 503]], [[0, 5]], [[600, 605]], [[1.5, 3]]] as FaceRange[][]) await expect(place(s, 509, bad)).rejects.toThrow(/نطاق المحفوظ/);
    await expect(place(s, 505, REAL)).rejects.toThrow(/داخلٌ في المحفوظ/);
    expect(await prisma.muddakirFace.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "MUDDAKIR_POSITION" } })).toBe(0);
  });

  it("الإضافة والإلحاق بنطاقات، وبلا محفوظٍ من أوّل المصحف لا يُكتب شيء", async () => {
    const s = await scaffold();
    await setStartPosition({ studentId: s.id, actorId: s.manager.id, page: 1, memorized: [] }, prisma);
    expect(await prisma.muddakirFace.count()).toBe(0);
    await setStartPosition({ studentId: s.id, actorId: s.manager.id, fromNas: true, page: 509, memorized: REAL }, prisma);
    expect(await getHafizPosition(s.id, prisma)).toMatchObject({ page: 509, fromNas: true, memorized: [[503, 508], [518, 604]] });
  });
});
