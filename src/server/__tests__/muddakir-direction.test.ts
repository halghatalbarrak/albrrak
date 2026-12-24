import { MuddakirDayStatus, MuddakirFaceState as F, ProgramKey } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { memorizationOrder } from "@/lib/muddakir";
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

// اتجاه الحفظ (§١): «من البقرة» ١ ← ٦، و«من الناس» ٦ ← ١ وداخل المرحلة بترتيب المصحف من أوّلها.

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const D = "2026-05-13"; // أربعاء
const NOW = new Date(`${D}T09:00:00Z`);
const next = (n: number, h = 9) => new Date(NOW.getTime() + n * 86_400_000 + (h - 9) * 3_600_000);
const iso = (t: Date) => t.toISOString().slice(0, 10);
const dval = (s: string) => new Date(`${s}T00:00:00Z`);

let seq = 0;
async function scaffold(track = 1) {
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
  if (track !== 1) await prisma.muddakirProfile.update({ where: { studentId: student.id }, data: { track } });
  return { id: student.id, userId: user.id, manager: await createUser(prisma) };
}
type S = Awaited<ReturnType<typeof scaffold>>;
/** يكرّر الوجه خمساً (= اكتماله) في لحظةٍ معيّنة. */
const recite = (s: S, page: number, when: Date, n = 5) => ingestEvents({
  actorUserId: s.userId,
  events: Array.from({ length: n }, (_, i) => ({ clientEventId: `e${++seq}`, type: "NEW_REP", occurredAt: new Date(when.getTime() + i * 1000).toISOString(), payload: { page } })),
}, prisma, new Date(when.getTime() + 60_000));
const move = (s: S, page: number, fromNas: boolean | undefined, when = NOW, certifyPrevious = false) => setHafizPosition({ studentId: s.id, page, fromNas, certifyPrevious, actorId: s.manager.id }, prisma, when);
const pagesIn = async (s: S, state: F) => (await prisma.muddakirFace.findMany({ where: { studentId: s.id, state }, orderBy: { page: "asc" } })).map((f) => f.page);
const plan = (s: S, when = NOW) => todayPlan(s.id, iso(when), prisma, when);
const seq1 = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const bounds = async (s: S) => (await getHafizPosition(s.id, prisma)).stages;
/** سردٌ ناجح للمرحلة الحاليّة. */
async function pass(s: S) {
  const examiner = await createUser(prisma, { roles: ["RECITER"] });
  return recordStageRecitation({ examinerUserId: examiner.id, studentId: s.id, passed: true }, prisma, NOW);
}

describe("الترتيب", () => {
  it("كلّ وجهٍ مرّةً في الاتجاهين، و«من الناس» مراحله ٦ ← ١ وداخلها تصاعديّ", async () => {
    const s = await scaffold();
    const st = await bounds(s);
    expect(memorizationOrder(st, false)).toEqual(seq1(1, 604));
    expect(memorizationOrder(st, true)).toEqual([...st].reverse().flatMap((x) => seq1(x.startPage, x.endPage)));
  });
});

describe("الموضع وما قبله", () => {
  it("«من الناس» في الخامسة: السادسة وما قبل الموضع داخل الخامسة محفوظٌ في المراجعة، و١–٤ لا", async () => {
    const s = await scaffold();
    const st = await bounds(s), five = st[4], six = st[5], page = five.startPage + 10;
    expect(await move(s, page, true)).toMatchObject({ stage: 5, certified: [] });
    expect(await pagesIn(s, F.IN_REVIEW)).toEqual([...seq1(five.startPage, page - 1), ...seq1(six.startPage, 604)]);
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual([]);
    const v = await getHafizTodayView(s.id, prisma, NOW);
    expect(v.plan).toMatchObject({ newFaces: [page], ribat: [], yesterday: [] });
    expect(v.plan.reviewSlice.length).toBeGreaterThan(0);
    expect(v.stage).toMatchObject({ number: 5, currentPage: page, faceInStage: 11 });
    expect(await getHafizPosition(s.id, prisma)).toMatchObject({ page, fromNas: true });
    // دورة المراجعة كلّها من المحفوظ وحده.
    const week = (await Promise.all(seq1(0, 6).map(async (n) => (await plan(s, next(n))).reviewSlice))).flat();
    expect(week.sort((a, b) => a - b)).toEqual(await pagesIn(s, F.IN_REVIEW));
  }, 60_000);

  it("«من البقرة» في الخامسة: ١–٤ محفوظة، والسادسة لا", async () => {
    const s = await scaffold();
    const page = (await bounds(s))[4].startPage + 10;
    await move(s, page, false);
    expect(await pagesIn(s, F.IN_REVIEW)).toEqual(seq1(1, page - 1));
    expect((await plan(s)).newFaces).toEqual([page]);
  });

  it("تبديل الاتجاه: ما صار بعد الموضع يعود جديداً بتاريخه، والحديث وحده يبقى في الربط", async () => {
    const s = await scaffold();
    const st = await bounds(s), six = st[5].startPage;
    await move(s, six, false, next(-40));
    await recite(s, six, next(-30)); await recite(s, six + 1, next(-3));
    expect(await move(s, six + 5, true)).toMatchObject({ from: six + 2, stage: 6 });
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual([six + 1]);
    expect(await pagesIn(s, F.IN_REVIEW)).toEqual([six, ...seq1(six + 2, six + 4)]);
    expect((await pagesIn(s, F.NEW)).length).toBe(six - 1);
    expect(await plan(s)).toMatchObject({ newFaces: [six + 5], ribat: [six + 1] });
    // تعديل الموضع بلا اتجاهٍ يُبقي اتجاهه.
    await move(s, six + 6, undefined, next(0, 10));
    expect((await getHafizPosition(s.id, prisma)).fromNas).toBe(true);
  });

  it("الاعتماد بحسب الاتجاه: «من الناس» في الرابعة يعتمد ٦ و٥", async () => {
    const s = await scaffold();
    const page = (await bounds(s))[3].startPage;
    expect([...(await move(s, page, true, NOW, true)).certified].sort()).toEqual([5, 6]);
    expect(await prisma.muddakirRecitation.count()).toBe(2);
  });
});

describe("الحفظ يوماً بيوم", () => {
  it.each([[false, 1], [true, 6]])("من أوّله (من الناس = %s): الحصّة والرابطة والغد", async (fromNas, first) => {
    const s = await scaffold(2);
    await setStartPosition({ studentId: s.id, actorId: s.manager.id, fromNas }, prisma, next(0, 8));
    await prisma.muddakirDay.create({ data: { studentId: s.id, dayDate: dval(iso(next(-1))), status: MuddakirDayStatus.COMPLETE, completedAt: next(-1) } });
    const start = (await bounds(s))[first - 1].startPage;
    const p = await plan(s);
    expect(p.newFaces).toEqual([start, start + 1]);
    expect(p.linkingAyah).toEqual(await linkingAyahForLastPage(start + 1, prisma));
    expect((await getStageProgress(s.id, prisma)).stage).toBe(first);
    await recite(s, start, NOW);
    expect((await plan(s, next(0, 10))).newFaces).toEqual([start, start + 1]); // حصّة اليوم لا تتبدّل بإتمام بعضها
    await recite(s, start + 1, next(0, 11));
    expect((await plan(s, next(0, 12))).newFaces).toEqual([start, start + 1]);
    expect(await plan(s, next(1))).toMatchObject({ yesterday: [start, start + 1], newFaces: [start + 2, start + 3] });
  });

  it("يوم القضاء: حصّة الأمس حتى تتمّ كلّها، ثمّ حصّة اليوم", async () => {
    const s = await scaffold(2); // لا إتمام أمس
    await recite(s, 1, NOW);
    expect((await plan(s, next(0, 10))).newFaces).toEqual([1, 2]);
    await recite(s, 2, next(0, 11));
    expect((await plan(s, next(0, 12))).newFaces).toEqual([3, 4]);
  });

  it("«من الناس»: بعد ٦٠٤ لا رابطة، ثمّ أوّل الخامسة من الغد", async () => {
    const s = await scaffold(3);
    const five = (await bounds(s))[4].startPage;
    await move(s, 603, true, next(0, 8));
    expect(await plan(s)).toMatchObject({ newFaces: [603, 604], linkingAyah: null });
    await recite(s, 603, NOW); await recite(s, 604, next(0, 10));
    const v = await getHafizTodayView(s.id, prisma, next(1));
    expect(v.plan.newFaces).toEqual([five, five + 1, five + 2]);
    expect(v.stage?.number).toBe(5);
  });

  it("«من البقرة»: الحصّة تعبر حدّ المرحلة كما كانت", async () => {
    const s = await scaffold(3);
    const end = (await bounds(s))[0].endPage;
    await move(s, end, false);
    expect((await plan(s)).newFaces).toEqual([end, end + 1, end + 2]);
  });
});

describe("السرد والتثبيت", () => {
  it.each([[false, [1, 2, 3, 4, 5, 6]], [true, [6, 5, 4, 3, 2, 1]]])("المراحل بترتيب الاتجاه، ثمّ الختاميّ، ثمّ التثبيت (من الناس = %s)", async (fromNas, stages) => {
    const s = await scaffold();
    const st = await bounds(s);
    await prisma.muddakirProfile.update({ where: { studentId: s.id }, data: { fromNas, currentStageId: String(stages[0]) } });
    for (const [i, n] of stages.entries()) {
      const b = st[n - 1];
      expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: n, ready: false, awaitingFinal: false });
      await prisma.muddakirFace.createMany({ data: seq1(b.startPage, b.endPage).map((page) => ({ studentId: s.id, page, state: F.IN_REVIEW })) });
      expect((await getStageProgress(s.id, prisma)).ready).toBe(true);
      expect(await pass(s)).toMatchObject({ kind: "STAGE", stage: n, nextStage: stages[i + 1] ?? null });
    }
    expect((await getStageProgress(s.id, prisma)).awaitingFinal).toBe(true);
    expect((await plan(s)).newFaces).toEqual([]);
    expect((await estimateKhatmDate(s.id, NOW)).kind).toBe("COMPLETE");
    expect(await pass(s)).toMatchObject({ kind: "FINAL", graduated: true });
    expect(await prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId: s.id } })).toMatchObject({ phase: "TATHBIT", tathbitDegree: 1 });
  }, 60_000);
});

describe("الختمة المتوقّعة", () => {
  const days = (s: S, n: number, done: number) => prisma.muddakirDay.createMany({
    data: Array.from({ length: n }, (_, i) => ({ studentId: s.id, dayDate: dval(iso(next(-(i + 1)))), status: i < done ? MuddakirDayStatus.COMPLETE : MuddakirDayStatus.SHORTFALL })),
  });
  it("«من الناس»: الباقي ما بعد موضعه في اتجاهه، بمساره وانتظامه", async () => {
    const s = await scaffold();
    const first = (await bounds(s))[0]; // الأولى آخر مراحله
    await move(s, first.endPage - 9, true); // بقي عشرة أوجه
    expect((await estimateKhatmDate(s.id, NOW)).kind).toBe("INSUFFICIENT_DATA");
    await days(s, 20, 10);
    expect(await estimateKhatmDate(s.id, NOW)).toMatchObject({ kind: "DATE", remainingUnits: 10, regularityPct: 50, date: iso(next(20)) });
  });
  it("«من البقرة»: من الموضع نفسه يبقى ما بعده إلى ٦٠٤", async () => {
    const s = await scaffold(2);
    await move(s, 595, false);
    await days(s, 20, 20);
    expect(await estimateKhatmDate(s.id, NOW)).toMatchObject({ kind: "DATE", remainingUnits: 10, regularityPct: 100, date: iso(next(5)) });
  });
});

describe("البداية عند الإضافة والاستيراد", () => {
  it("مرحلةٌ بلا صفحة = أوّلها، والصفحة تغلب، و«من البقرة» بلا شيءٍ لا يُكتب له شيء", async () => {
    const s = await scaffold();
    const st = await bounds(s);
    await setStartPosition({ studentId: s.id, actorId: s.manager.id }, prisma);
    expect(await prisma.muddakirFace.count()).toBe(0);
    await setStartPosition({ studentId: s.id, actorId: s.manager.id, fromNas: true, stage: 4 }, prisma);
    expect((await getHafizPosition(s.id, prisma)).page).toBe(st[3].startPage);
    await setStartPosition({ studentId: s.id, actorId: s.manager.id, fromNas: true, stage: 4, page: 340 }, prisma);
    expect(await getHafizPosition(s.id, prisma)).toMatchObject({ page: 340, fromNas: true });
  });
});
