import { ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { DELETE, GET, PATCH, POST } from "@/app/api/muddakir/deputies/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { listHafizForSupervisor, listSupervisorsWithLoad, assignSupervisor, enrollInMuddakir } from "../muddakir-enrollment";
import { cancelDeputies, countDeputies, createDeputies, deputyNotices, deputyPage, seeDeputyNotice } from "../muddakir-deputy";
import { supervisedIds } from "../muddakir-scope";
import {
  confirmWeekRegularity, markHeard, meetingWeek, recordSupervisorError, reverseWeekGrants, setMeetingAttendance, setReviewCycleDays, supervisorDashboard, supervisorHafizDetail,
} from "../muddakir-supervisor";
import { opineOnTrack } from "../muddakir-track";
import { getHafizReport } from "../muddakir-report";
import { assertReadsKhatm } from "../student-access";
import { assertCanSeeMarks } from "../mushaf-marks";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = 86_400_000;
const NOW = new Date();
const shift = (n: number) => makkahDayDate(new Date(NOW.getTime() + n * DAY));
const later = (n: number) => new Date(NOW.getTime() + n * DAY);
const ERR = expect.any(Error);

async function scaffold(max = 2) {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  await prisma.setting.createMany({ data: Object.entries({ tracks: [1, 2, 3], ribatWindowDays: { "1": 20, "2": 15, "3": 10 }, meetingDay: "WEDNESDAY", maxHafizPerSupervisor: max, reviewCycleDays: 7 }).map(([key, value]) => ({ programId: mud.id, key, value: value as never })) });
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER], authId: "dep-m" });
  const [absent, b, c] = [await createUser(prisma, { roles: [Role.ARIF], authId: "dep-a" }), await createUser(prisma, { roles: [Role.ARIF], authId: "dep-b" }), await createUser(prisma, { roles: [Role.ARIF], authId: "dep-c" })];
  const hafiz = async (supervisorId: string) => {
    const { student, user } = await createStudent(prisma);
    await enrollInMuddakir({ studentId: student.id, actorId: manager.id });
    await assignSupervisor({ studentId: student.id, supervisorId, actorId: manager.id });
    return { id: student.id, userId: user.id };
  };
  const [h1, h2] = [await hafiz(absent.id), await hafiz(absent.id)];
  const [k1, k2] = [await hafiz(b.id), await hafiz(b.id)]; // النائب مكتمل العدد
  return { manager, absent, b, c, h1, h2, k1, k2 };
}
type S = Awaited<ReturnType<typeof scaffold>>;
const cover = (s: S, items = [{ studentId: s.h1.id, deputyId: s.b.id }, { studentId: s.h2.id, deputyId: s.c.id }], from = shift(0), to = shift(3), now = NOW) =>
  createDeputies(s.manager.id, { absentId: s.absent.id, startsOn: from, endsOn: to, items }, prisma, now);
const act = (who: string, studentId: string) => ({ actorUserId: who, studentId });

describe("النائب في مدّته", () => {
  it("يرى من وُزّع عليه وحدهم، ولو اكتمل عدده، والمشرف الأصليّ لا يتغيّر", async () => {
    const s = await scaffold();
    expect(new Set(await supervisedIds(prisma, s.b.id))).toEqual(new Set([s.k1.id, s.k2.id]));
    await cover(s);
    expect(new Set(await supervisedIds(prisma, s.b.id))).toEqual(new Set([s.k1.id, s.k2.id, s.h1.id]));
    expect(await supervisedIds(prisma, s.c.id)).toEqual([s.h2.id]);
    const mine = (await supervisorDashboard(s.c.id)).hafiz;
    expect(mine).toMatchObject([{ studentId: s.h2.id, attendance: "NONE", deputy: { name: s.absent.nameAsInId, until: shift(3) } }]);
    expect((await listHafizForSupervisor(s.c.id)).map((h) => [h.studentId, h.supervisorId])).toEqual([[s.h2.id, s.absent.id]]);
    expect((await supervisorDashboard(s.absent.id)).hafiz).toHaveLength(2); // الغائب كما كان
    expect((await listSupervisorsWithLoad()).map((x) => x.load).sort()).toEqual([0, 2, 2]);
    await assertReadsKhatm({ id: s.c.id, roles: [Role.ARIF] }, [s.h2.id], []);
    await assertCanSeeMarks({ id: s.c.id, roles: [Role.ARIF] }, s.h2.id);
    await expect(assertReadsKhatm({ id: s.c.id, roles: [Role.ARIF] }, [s.h1.id], [])).rejects.toThrow();
    await expect(assertCanSeeMarks({ id: s.c.id, roles: [Role.ARIF] }, s.h1.id)).rejects.toThrow();
  });

  it("يسمّع ويسجّل الخطأ والحضور ويؤكّد، واسمه في كلّ عمل؛ وليس له غيرها", async () => {
    const s = await scaffold();
    await cover(s);
    await prisma.mushafLine.create({ data: { page: 5, lineNo: 3, startSurah: 2, startAyah: 1, endSurah: 2, endAyah: 2 } });
    await prisma.muddakirFace.create({ data: { studentId: s.h2.id, page: 5, state: "IN_RIBAT", firstMemorizedOn: new Date(`${shift(0)}T00:00:00Z`) } });
    const a = act(s.c.id, s.h2.id);
    expect(await markHeard({ ...a, page: 5 })).toEqual({ heard: true });
    await recordSupervisorError({ ...a, page: 5, lineNo: 3 });
    await setMeetingAttendance({ ...a, status: "PRESENT" });
    await confirmWeekRegularity(a);
    const weekStart = new Date(`${meetingWeek(NOW, "WEDNESDAY").weekStart}T00:00:00Z`);
    expect(await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: s.h2.id, page: 5 } })).toMatchObject({ heardById: s.c.id });
    expect(await prisma.muddakirError.findFirstOrThrow({ where: { studentId: s.h2.id } })).toMatchObject({ recordedById: s.c.id });
    expect(await prisma.muddakirWeek.findFirstOrThrow({ where: { studentId: s.h2.id } })).toMatchObject({ confirmedById: s.c.id });
    expect(await prisma.muddakirMeetingAttendance.findMany()).toMatchObject([{ studentId: s.h2.id, weekStart, status: "PRESENT", markedBy: s.c.id }]);
    const d = await supervisorHafizDetail(s.absent.id, s.h2.id);
    expect(d.log.map((x) => [x.act, x.by, x.deputy])).toEqual(["CONFIRM", "PRESENT", "ERROR", "HEARD"].map((x) => [x, s.c.nameAsInId, true]));
    expect(d.deputy).toBeNull();
    expect((await supervisorHafizDetail(s.c.id, s.h2.id)).deputy).toEqual({ name: s.absent.nameAsInId, until: shift(3) });

    for (const denied of [() => setReviewCycleDays({ ...a, days: 9 }), () => opineOnTrack({ ...a, text: "رأي" }), () => reverseWeekGrants(a)]) await expect(denied()).rejects.toMatchObject({ key: "deputyLimited" });
    await expect(markHeard({ ...act(s.c.id, s.h1.id), page: 5 })).rejects.toMatchObject({ key: "notSupervisingThisHafiz" });
  });

  it("قبل المدّة وبعدها لا يرى ولا يعمل، بلا مهمّةٍ تُنهيها", async () => {
    const s = await scaffold();
    await cover(s, undefined, shift(1), shift(2));
    for (const [at, seen] of [[NOW, 0], [later(1), 1], [later(2), 1], [later(3), 0]] as const) {
      expect((await supervisorDashboard(s.c.id, prisma, at)).hafiz).toHaveLength(seen);
      const mark = setMeetingAttendance({ ...act(s.c.id, s.h2.id), status: "ABSENT" }, prisma, at);
      if (seen) await mark; else await expect(mark).rejects.toEqual(ERR);
    }
  });

  it("تسقط إن نُقل الحافظ إلى مشرفٍ آخر، أو لم يعد النائب مشرفاً", async () => {
    const s = await scaffold();
    await cover(s);
    await prisma.user.update({ where: { id: s.b.id }, data: { roles: [Role.GUARDIAN] } });
    expect(await supervisedIds(prisma, s.b.id)).not.toContain(s.h1.id);
    const other = await createUser(prisma, { roles: [Role.ARIF] });
    await assignSupervisor({ studentId: s.h2.id, supervisorId: other.id, actorId: s.manager.id });
    expect(await supervisedIds(prisma, s.c.id)).toEqual([]);
  });
});

describe("المدير", () => {
  it("يرفض ما لا يصحّ", async () => {
    const s = await scaffold();
    const one = (studentId: string, deputyId: string) => cover(s, [{ studentId, deputyId }]);
    await expect(cover(s, [])).rejects.toMatchObject({ key: "depPickOne" });
    await expect(one(s.h1.id, s.absent.id)).rejects.toMatchObject({ key: "depInvalid" });
    await expect(one(s.h1.id, s.manager.id)).rejects.toMatchObject({ key: "depInvalid" });
    await expect(one(s.k1.id, s.c.id)).rejects.toMatchObject({ key: "depHafizNotHis" });
    await expect(cover(s, undefined, shift(-1))).rejects.toMatchObject({ key: "subStartPast" });
    await expect(cover(s, undefined, shift(3), shift(1))).rejects.toMatchObject({ key: "subEndBeforeStart" });
    await prisma.user.update({ where: { id: s.h1.userId }, data: { roles: [Role.STUDENT, Role.ARIF] } });
    await expect(one(s.h1.id, s.h1.userId)).rejects.toMatchObject({ key: "depHimself" });
    await cover(s);
    await expect(one(s.h1.id, s.c.id)).rejects.toMatchObject({ key: "depOverlap" });
    // النائب لا يغيب في المدّة نفسها
    await expect(createDeputies(s.manager.id, { absentId: s.b.id, startsOn: shift(2), endsOn: shift(5), items: [{ studentId: s.k1.id, deputyId: s.c.id }] })).rejects.toMatchObject({ key: "depAbsentToo" });
    expect(await countDeputies()).toBe(1);
  });

  it("يُنهي نائباً واحداً فوراً، ويبقى الآخر، ويُوكَّل غيره مكانه", async () => {
    const s = await scaffold();
    const { id } = await cover(s);
    await cancelDeputies(s.manager.id, { id, deputyId: s.c.id });
    expect(await supervisedIds(prisma, s.c.id)).toEqual([]);
    expect(await supervisedIds(prisma, s.b.id)).toContain(s.h1.id);
    const page = await deputyPage();
    expect(page.rows[0]!.deputies.map((d) => d.state).sort()).toEqual(["active", "cancelled"]);
    expect(page.supervisors.find((x) => x.id === s.absent.id)!.hafiz).toHaveLength(2);
    await cover(s, [{ studentId: s.h2.id, deputyId: s.b.id }]);
    expect(await supervisedIds(prisma, s.b.id)).toContain(s.h2.id);
  });

  it("يسجّل حضور أيّ حافظ، ويظهر في تقريره، والمشرف الغريب لا يسجّل", async () => {
    const s = await scaffold();
    await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]); // تقرير الحافظ يحتاج المصحف
    await setMeetingAttendance({ ...act(s.manager.id, s.k1.id), status: "ABSENT" });
    expect((await getHafizReport(s.k1.id)).weeks).toMatchObject([{ attendance: "ABSENT", confirmed: false }]);
    await setMeetingAttendance({ ...act(s.b.id, s.k1.id), status: "NONE" });
    expect((await getHafizReport(s.k1.id)).weeks).toEqual([]);
    expect((await supervisorHafizDetail(s.manager.id, s.k1.id)).log.map((x) => [x.act, x.by])).toEqual([["NONE", s.b.nameAsInId], ["ABSENT", s.manager.nameAsInId]]);
    await expect(setMeetingAttendance({ ...act(s.absent.id, s.k1.id), status: "PRESENT" })).rejects.toEqual(ERR);
    await expect(setMeetingAttendance({ ...act(s.manager.id, s.k1.id), status: "LATE" })).rejects.toEqual(ERR);
  });
});

describe("الإشعار والمسار", () => {
  it("يصل النائب والحافظ، ويختفي بـ«علمت» عند صاحبه وحده، ويعود عند الإنهاء", async () => {
    const s = await scaffold();
    const { id } = await cover(s);
    const hafizNames = [(await prisma.user.findUniqueOrThrow({ where: { id: s.h2.userId } })).nameAsInId];
    expect(await deputyNotices(s.c.id)).toEqual([{ id, side: "deputy", cancelled: false, from: shift(0), to: shift(3), absentName: s.absent.nameAsInId, deputyName: s.c.nameAsInId, hafiz: hafizNames }]);
    expect(await deputyNotices(s.h1.userId)).toMatchObject([{ side: "hafiz", deputyName: s.b.nameAsInId, hafiz: [] }]);
    expect(await deputyNotices(s.k1.userId)).toEqual([]);
    await seeDeputyNotice(s.c.id, id);
    expect(await deputyNotices(s.c.id)).toEqual([]);
    expect(await deputyNotices(s.h2.userId)).toHaveLength(1);
    await cancelDeputies(s.manager.id, { id });
    expect(await deputyNotices(s.c.id)).toMatchObject([{ cancelled: true }]);
    expect(await deputyNotices(s.c.id, prisma, later(4))).toEqual([]);
  });

  it("المسار: الإدارة وحدها تنشئ وتُنهي وترى، ولكلٍّ إشعاراته", async () => {
    const s = await scaffold();
    const call = async (fn: (r: Request) => Promise<Response>, authId: string, method = "GET", body?: object, q = "") =>
      fn(new Request(`http://localhost/api/muddakir/deputies${q}`, { method, headers: { authorization: `Bearer ${await mintJwt(authId)}` }, body: body && JSON.stringify(body) }));
    const input = { absentId: s.absent.id, startsOn: shift(0), endsOn: shift(1), items: [{ studentId: s.h1.id, deputyId: s.b.id }] };
    expect((await call(POST, "dep-b", "POST", input)).status).toBe(403);
    expect((await call(GET, "dep-b")).status).toBe(403);
    const made = await call(POST, "dep-m", "POST", input);
    expect(made.status).toBe(200);
    const { id } = (await made.json()) as { id: string };
    expect(((await (await call(GET, "dep-b", "GET", undefined, "?notices=1")).json()) as { notices: unknown[] }).notices).toHaveLength(1);
    expect((await call(PATCH, "dep-b", "PATCH", { id })).status).toBe(200);
    expect((await call(DELETE, "dep-b", "DELETE", { id })).status).toBe(403);
    expect((await call(DELETE, "dep-m", "DELETE", { id })).status).toBe(200);
  });
});
