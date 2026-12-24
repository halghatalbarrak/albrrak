import { AutoEventType, MuddakirFaceState as F, MuddakirStaffRole, PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as readPosition, POST as savePosition } from "@/app/api/muddakir/position/route";
import { todayPlan } from "../muddakir-day";
import { enrollInMuddakir } from "../muddakir-enrollment";
import { ingestEvents } from "../muddakir-events";
import { setLegacyPosition } from "../muddakir-legacy";
import { getHafizPosition, setHafizPosition } from "../muddakir-position";
import { getStageProgress } from "../muddakir-stages";
import { confirmWeekRegularity } from "../muddakir-supervisor";
import { getHafizTodayView } from "../muddakir-today-view";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// «تعديل موضع الحافظ»: يؤثّر في خطّة اليوم نفسه، والرجوع يغيّر الحالات وحدها، والمنع على غير المدير.

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const D = "2026-05-13"; // أربعاء
const NOW = new Date(`${D}T09:00:00Z`);
const next = (n: number, h = 9) => new Date(NOW.getTime() + n * 86_400_000 + (h - 9) * 3_600_000);
const iso = (t: Date) => t.toISOString().slice(0, 10);
const dval = (s: string) => new Date(`${s}T00:00:00Z`);

let seq = 0;
async function actor(roles: Role[], staff?: MuddakirStaffRole) {
  const authId = `authsub-position-${++seq}`;
  const user = await createUser(prisma, { roles, authId, isActive: true });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, jwt: await mintJwt(authId) };
}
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
  return { id: student.id, userId: user.id, manager: await actor([], MuddakirStaffRole.MANAGER) };
}
type S = Awaited<ReturnType<typeof scaffold>>;
/** يكرّر الوجه خمساً (= اكتماله) في لحظةٍ معيّنة. */
const recite = (s: S, page: number, when: Date, n = 5) => ingestEvents({
  actorUserId: s.userId,
  events: Array.from({ length: n }, (_, i) => ({ clientEventId: `e${++seq}`, type: "NEW_REP", occurredAt: new Date(when.getTime() + i * 1000).toISOString(), payload: { page } })),
}, prisma, new Date(when.getTime() + 60_000));
const move = (s: S, page: number, when = NOW, certifyPrevious = false) => setHafizPosition({ studentId: s.id, page, actorId: s.manager.id, certifyPrevious }, prisma, when);
const pagesIn = async (s: S, state: F) => (await prisma.muddakirFace.findMany({ where: { studentId: s.id, state }, orderBy: { page: "asc" } })).map((f) => f.page);
const plan = (s: S, when = NOW) => todayPlan(s.id, iso(when), prisma, when);
const seq1 = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

describe("التقدّم", () => {
  it("من لم يبدأ: ما قبله مراجعةٌ لا ربط، والجديد منه، والمرحلة منه، وشاشته في اليوم نفسه", async () => {
    const s = await scaffold();
    expect((await plan(s)).newFaces).toEqual([1]);
    expect(await move(s, 150)).toMatchObject({ from: 1, to: 150, stage: 2, certified: [] });
    expect(await pagesIn(s, F.IN_REVIEW)).toEqual(seq1(1, 149));

    const v = await getHafizTodayView(s.id, prisma, NOW);
    expect(v.plan.newFaces).toEqual([150]);
    expect(v.plan.ribat).toEqual([]);
    expect(v.plan.yesterday).toEqual([]);
    expect(v.plan.reviewSlice.length).toBeGreaterThan(0);
    expect(v.stage).toMatchObject({ number: 2, currentPage: 150 });
    expect(v.meeting.facesToRead).toBe(0); // لم يحفظها هذا الأسبوع
    expect((await getStageProgress(s.id, prisma)).stage).toBe(2);
    // تاريخ حفظها غير معروف فلا يُخترع، ولم يسمعها مشرف.
    expect(await prisma.muddakirFace.count({ where: { studentId: s.id, OR: [{ firstMemorizedOn: { not: null } }, { heardAt: { not: null } }] } })).toBe(0);
    // دورة المراجعة تغطّيها كلّها مرّةً.
    const week = await Promise.all(seq1(0, 6).map(async (n) => (await plan(s, next(n))).reviewSlice));
    expect(week.flat().sort((a, b) => a - b)).toEqual(seq1(1, 149));
  }, 60_000);

  it("من بدأ أيامه: القديم من ربطه إلى المراجعة بتواريخه، والحديث يبقى، ثمّ يكمل من موضعه الجديد", async () => {
    const s = await scaffold();
    await recite(s, 1, next(-21)); await recite(s, 2, next(-20)); await recite(s, 3, next(-1));
    await move(s, 50, next(0, 10));
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual([2, 3]); // نافذة المسار ١ عشرون يوماً
    const p = await plan(s, next(0, 11));
    expect(p).toMatchObject({ newFaces: [50], yesterday: [3], ribat: [2] });
    expect((await prisma.muddakirFace.findUniqueOrThrow({ where: { studentId_page: { studentId: s.id, page: 1 } } }))).toMatchObject({ state: F.IN_REVIEW, firstMemorizedOn: dval(iso(next(-21))) });
    await recite(s, 50, next(0, 12));
    expect(await plan(s, next(1))).toMatchObject({ yesterday: [50], newFaces: [51] });
  });
});

describe("الرجوع", () => {
  it("الحالات وحدها تتغيّر: التواريخ والأخطاء والأيّام والأحداث باقية، ولا تعود الأوجه من أحداثٍ قديمة", async () => {
    const s = await scaffold();
    await recite(s, 1, next(-3)); await recite(s, 2, next(-2)); await recite(s, 3, next(-1)); await recite(s, 4, NOW);
    await prisma.muddakirError.create({ data: { studentId: s.id, page: 3, lineNo: 2, source: "SUPERVISOR", openedOn: dval(iso(next(-1))) } });
    await prisma.muddakirFace.update({ where: { studentId_page: { studentId: s.id, page: 3 } }, data: { state: F.HEARD, heardAt: next(-1), heardById: "x", repErrors: 4 } });
    const count = async () => [await prisma.muddakirEvent.count(), await prisma.muddakirDay.count(), await prisma.muddakirDayFace.count(), await prisma.muddakirError.count(), await prisma.muddakirFace.count()];
    const before = await count();

    expect(await move(s, 3, next(0, 10))).toMatchObject({ from: 5, to: 3 });
    expect(await count()).toEqual(before);
    expect(await pagesIn(s, F.NEW)).toEqual([3, 4]);
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual([1, 2]); // محفوظه الحقيقيّ يبقى في ربطه
    expect(await prisma.muddakirFace.findUniqueOrThrow({ where: { studentId_page: { studentId: s.id, page: 3 } } })).toMatchObject({ firstMemorizedOn: dval(iso(next(-1))), heardAt: next(-1), repErrors: 4 });

    // الخطّة تعيد اشتقاق اليوم، وفيه تكرار الوجه ٤ قبل التعديل.
    const v = await getHafizTodayView(s.id, prisma, next(0, 11));
    expect(v.plan).toMatchObject({ newFaces: [3], yesterday: [], ribat: [1, 2] });
    expect(v.plan.openTreatments).toHaveLength(1);
    expect(v.positionSetAt).toBe(next(0, 10).toISOString());
    // حدثٌ متأخّر الوصول سُجّل قبل التعديل: يُحفظ ولا يعيد الوجه.
    await recite(s, 4, next(0, 8));
    expect(await pagesIn(s, F.NEW)).toEqual([3, 4]);
  });

  it("إعادة الحفظ: بتاريخها الجديد، ويبقى في الربط حتى يسمعه المشرف ثانيةً", async () => {
    const s = await scaffold();
    await recite(s, 1, next(-40));
    await prisma.muddakirFace.updateMany({ where: { studentId: s.id }, data: { state: F.HEARD, heardAt: next(-39) } });
    await move(s, 1, next(-30));
    await recite(s, 1, next(-29));
    expect(await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: s.id } })).toMatchObject({ state: F.IN_RIBAT, firstMemorizedOn: dval(iso(next(-29))) });
    expect(await plan(s)).toMatchObject({ ribat: [1], newFaces: [2] });
  });

  it("جهازٌ لم يصله التعديل يُتمّ وجهاً من خطّته القديمة: لا يقفز الموضع", async () => {
    const s = await scaffold();
    await move(s, 30, next(-1));
    await move(s, 10, NOW);
    await recite(s, 30, next(0, 10));
    expect((await plan(s, next(0, 11))).newFaces).toEqual([10]);
    // وتأخّر أيّامٍ صحيحةٍ دفعةً واحدة يُحسب كلّه.
    await ingestEvents({ actorUserId: s.userId, events: [10, 11, 12].flatMap((page, d) => Array.from({ length: 5 }, (_, i) => ({ clientEventId: `late${page}-${i}`, type: "NEW_REP", occurredAt: new Date(next(d, 12).getTime() + i * 1000).toISOString(), payload: { page } }))) }, prisma, next(2, 13));
    expect(await pagesIn(s, F.IN_RIBAT)).toEqual([10, 11, 12]);
  });

  it("إلى مرحلةٍ اجتازها: بعد إعادة حفظها ينتقل إلى التالية بلا سردٍ ثانٍ", async () => {
    const s = await scaffold();
    await move(s, 110, next(-2), true);
    await move(s, 101, next(-1));
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 1, ready: false });
    await recite(s, 101, NOW);
    expect(await getStageProgress(s.id, prisma)).toMatchObject({ stage: 2, ready: false });
  });
});

describe("اعتماد المراحل السابقة والسجلّ", () => {
  it("غير مفعّلٍ افتراضيّاً، وبالاختيار يُعتمد ما لم يُعتمد وحده، بلا نقاط", async () => {
    const s = await scaffold();
    await move(s, 250);
    expect(await prisma.muddakirRecitation.count()).toBe(0);
    expect((await move(s, 250, next(0, 10), true)).certified).toEqual([1, 2]);
    expect((await move(s, 350, next(0, 11), true)).certified).toEqual([3]);
    expect((await prisma.muddakirRecitation.findMany({ orderBy: { stage: "asc" } })).map((r) => [r.stage, r.passed, r.isLegacy])).toEqual([[1, true, true], [2, true, true], [3, true, true]]);

    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 50, grantSource: PointGrantSource.AUTO } });
    await prisma.autoGrantRule.create({ data: { pointItemId: item.id, eventType: AutoEventType.MUDDAKIR_STAGE_COMPLETE, active: true } });
    expect((await confirmWeekRegularity({ actorUserId: s.manager.id, studentId: s.id }, prisma, next(0, 12))).stageCompletions).toBe(0);
  });

  it("السجلّ: من ومتى ومن أين إلى أين، وكلّ تعديلٍ صفّ", async () => {
    const s = await scaffold();
    await move(s, 150); await move(s, 20, next(0, 10));
    const rows = await prisma.auditLog.findMany({ where: { action: "MUDDAKIR_POSITION", entityId: s.id }, orderBy: { at: "asc" } });
    expect(rows.map((r) => [r.actorId, r.at, JSON.parse(r.label!)])).toEqual([
      [s.manager.id, NOW, { from: 1, to: 150, certified: [], fromNas: false, wasFromNas: false }], [s.manager.id, next(0, 10), { from: 150, to: 20, certified: [], fromNas: false, wasFromNas: false }],
    ]);
    expect(await getHafizPosition(s.id, prisma)).toMatchObject({ page: 20, last: { from: 150, to: 20, at: next(0, 10).toISOString() } });
  });

  it("موضع الإلحاق والاستيراد يُطبَّق أيضاً، والمحفوظ سابقاً دون تطبيق لا يتغيّر بالقراءة", async () => {
    const s = await scaffold();
    await prisma.muddakirProfile.update({ where: { studentId: s.id }, data: { startPage: 90 } }); // كما كان يُحفظ قديماً
    expect((await plan(s)).newFaces).toEqual([1]);
    await setLegacyPosition({ studentId: s.id, page: 90, actorId: s.manager.id }, prisma);
    expect((await getHafizPosition(s.id, prisma)).page).toBe(90);
  });

  it("يُرفض: صفحةٌ خارج المدى، ومن أتمّ الحفظ", async () => {
    const s = await scaffold();
    for (const page of [0, 605, 1.5]) await expect(move(s, page)).rejects.toThrow();
    await prisma.muddakirProfile.update({ where: { studentId: s.id }, data: { phase: "TATHBIT" } });
    await expect(move(s, 10)).rejects.toThrow(/التثبيت/);
    expect(await prisma.auditLog.count({ where: { action: "MUDDAKIR_POSITION" } })).toBe(0);
  });
});

describe("الصلاحيّة في الخادم", () => {
  it("مدير المُدَّكِر ومدير المنصّة وحدهما، قراءةً وكتابة، ومباشرةً بعد بدء الأيّام", async () => {
    const s = await scaffold();
    await recite(s, 1, new Date(Date.now() - 5 * 86_400_000)); // كان موضعه مقفلاً
    const post = (jwt: string, page = 40) => savePosition(new Request("http://x/api", { method: "POST", headers: { authorization: `Bearer ${jwt}` }, body: JSON.stringify({ studentId: s.id, page }) }));
    const get = (jwt: string) => readPosition(new Request(`http://x/api?studentId=${s.id}`, { headers: { authorization: `Bearer ${jwt}` } }));
    const denied = [
      await actor([], MuddakirStaffRole.ADMIN), await actor([], MuddakirStaffRole.SUPERVISOR), await actor([], MuddakirStaffRole.EXAMINER),
      await actor([Role.TEACHER]), await actor([Role.ARIF]), await actor([Role.STUDENT]),
    ];
    for (const a of denied) { expect((await post(a.jwt)).status).toBe(403); expect((await get(a.jwt)).status).toBe(403); }
    expect(await prisma.muddakirAdminRequest.count()).toBe(0);
    expect((await getHafizPosition(s.id, prisma)).page).toBe(2);
    expect((await post(s.manager.jwt)).status).toBe(200);
    expect((await post((await actor([Role.SUPER_ADMIN])).jwt, 60)).status).toBe(200);
    expect((await getHafizPosition(s.id, prisma)).page).toBe(60);
  });
});
