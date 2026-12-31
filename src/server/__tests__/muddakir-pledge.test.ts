import { ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as absenceGet, POST as absencePost } from "@/app/api/muddakir/quran-day/absence/route";
import { GET as historyGet } from "@/app/api/muddakir/quran-day/history/route";
import { GET as pledgeGet, POST as pledgePost } from "@/app/api/muddakir/pledge/route";
import { GET as todayGet } from "@/app/api/muddakir/today/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { assignToListener } from "../muddakir-listeners";
import { myNotices } from "../muddakir-notice";
import { PLEDGES_START, type MyPledge, type PledgeDoc } from "../muddakir-pledge";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { addReminders } from "../muddakir-reminders";
import { meetingWeek, setMeetingAttendance } from "../muddakir-supervisor";
import { closeQuranDay, openQuranDay } from "../quran-day";
import type { AbsencePage } from "../quran-day-absence";
import { suspendedDays } from "../quran-day-suspension";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

const DAY = 86_400_000, NOW = new Date();
const later = (n: number) => new Date(NOW.getTime() + n * DAY);
const iso = (n: number) => makkahDayDate(later(n));
const SIGN = [[100, 100, 300, 250, 500, 100], [520, 200, 700, 200]];
let programId: string, seq = 0;

beforeEach(async () => {
  await resetDb();
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id;
  await prisma.setting.create({ data: { key: PLEDGES_START, value: iso(-60) } });
});
afterAll(() => prisma.$disconnect());

type Handler = (r: Request) => Promise<Response>;
async function agent(userId: string) {
  const authId = `pledge-${++seq}`;
  await prisma.user.update({ where: { id: userId }, data: { authId } });
  const headers = { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" };
  return { id: userId, call: async <T = Record<string, unknown>>(fn: Handler, body?: object, q = "") => {
    const r = await fn(new Request(`http://t/${q}`, { headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }));
    return { status: r.status, body: (await r.json()) as T & { key?: string } };
  } };
}
async function scene() {
  const boss = await agent((await createUser(prisma, { roles: [Role.SUPER_ADMIN] })).id), manager = await agent((await createUser(prisma, { roles: [] })).id);
  const admin = await agent((await createUser(prisma, { roles: [] })).id), arif = await agent((await createUser(prisma, { roles: [Role.ARIF] })).id), listener = await createUser(prisma, { roles: [] });
  await prisma.muddakirStaff.createMany({ data: [{ userId: manager.id, role: "MANAGER", assignedBy: "x" }, { userId: admin.id, role: "ADMIN", assignedBy: "x" }] });
  await prisma.muddakirListener.create({ data: { userId: listener.id, inviteId: "i" } });
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId, startedAt: later(-50) } });
  await prisma.muddakirFace.createMany({ data: [1, 2, 3].map((page) => ({ studentId: student.id, page, state: "IN_REVIEW" as const })) });
  await prisma.muddakirSupervision.create({ data: { studentId: student.id, supervisorId: arif.id } });
  await assignToListener(manager.id, listener.id, [student.id]);
  return { boss, manager, admin, arif, listener, studentId: student.id, name: user.nameAsInId, hafiz: await agent(user.id) };
}
type S = Awaited<ReturnType<typeof scene>>;
const kinds = async (id: string) => (await myNotices(id)).map((n) => n.kind).sort();
const page = async (p: S["boss"]) => (await p.call<AbsencePage>(absenceGet)).body;
const mine = async (s: S) => (await s.hafiz.call<MyPledge>(pledgeGet)).body;
const points = async (studentId: string) => (await prisma.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } }))._sum.amount ?? 0;

/** غاب عن برنامج حصادٍ ثمّ أُعيد. */
async function restored(s: S, when = -10) {
  await openQuranDay(s.manager.id, prisma, later(when));
  await closeQuranDay(s.manager.id, [s.studentId], prisma, later(when));
  const { id } = await prisma.quranDaySuspension.findFirstOrThrow({ where: { studentId: s.studentId, decision: null } });
  expect((await s.boss.call(absencePost, { action: "restore", id })).status).toBe(200);
  return id;
}

describe("الإعادة في برنامج الحصاد", () => {
  it("الإدارة تعيد، ومدير مُدَّكِر وحده يحدّد الموعد، وتُبلَّغ الإدارة بالموعد ثمّ التوقيع ثمّ النتيجة", async () => {
    const s = await scene(), id = await restored(s);
    expect(await kinds(s.manager.id)).toEqual(["HASAD_RESTORED"]);
    expect([(await page(s.boss)).schedules, (await page(s.manager)).schedules]).toEqual([false, true]);
    const schedule = { action: "schedule", id, date: iso(2), listenerId: s.listener.id };
    expect(await s.boss.call(absencePost, schedule)).toMatchObject({ status: 403, body: { key: "makeupManagerOnly" } });
    expect((await s.manager.call(absencePost, schedule)).status).toBe(200);
    expect(await myNotices(s.boss.id)).toMatchObject([{ kind: "HASAD_SCHEDULED", name: s.name, day: iso(2), to: s.listener.nameAsInId }]);
    const { pending } = await mine(s);
    expect((await s.hafiz.call(pledgePost, { ref: pending!.ref, strokes: SIGN, locale: "ar" })).status).toBe(201);
    expect(await kinds(s.boss.id)).toEqual(["HASAD_SCHEDULED", "PLEDGE_SIGNED"]);
    await openQuranDay(s.manager.id, prisma, later(2), true);
    await closeQuranDay(s.manager.id, [s.studentId], prisma, later(2));
    expect(await kinds(s.boss.id)).toEqual(["HASAD_MISSED", "HASAD_SCHEDULED", "PLEDGE_SIGNED"]);
    // غاب بعد تعهّده
    expect((await page(s.boss)).suspended).toMatchObject([{ history: { due: true, pledge: { kind: "HASAD" } } }]);
  });
});

describe("التعهّد", () => {
  it("لا تُفتح شاشته حتّى يوقّع، والتوقيع الفارغ لا يُقبل، ويُحفظ نصّه بلا تعديل", async () => {
    const s = await scene(), ref = await restored(s);
    expect(await s.hafiz.call(todayGet)).toMatchObject({ status: 403, body: { key: "hafizPledgeDue" } });
    expect(await mine(s)).toMatchObject({ pending: { kind: "HASAD", ref, name: s.name }, waiting: false, signed: [] });
    for (const strokes of [undefined, [], [[5, 5]], [[5, 5, 20, 20]], [[0, 0, 5000, 10]], "x"]) expect(await s.hafiz.call(pledgePost, { ref, strokes })).toMatchObject({ status: 400, body: { key: "pledgeUnsigned" } });
    expect((await s.boss.call(pledgePost, { ref, strokes: SIGN })).status).toBe(403);
    const { body, status } = await s.hafiz.call<{ id: string }>(pledgePost, { ref, strokes: SIGN, locale: "ar" });
    expect(status).toBe(201);
    expect(await s.hafiz.call(pledgePost, { ref, strokes: SIGN })).toMatchObject({ status: 400, body: { key: "pledgeNotDue" } });
    expect((await s.hafiz.call(todayGet)).status).toBe(200);
    const doc = (await s.hafiz.call<PledgeDoc>(pledgeGet, undefined, `?id=${body.id}`)).body;
    expect(doc).toMatchObject({ name: s.name, strokes: SIGN, locale: "ar" });
    expect(doc.text).toBe(`أنا ${s.name}، غبت عن برنامج الحصاد. أتعهد ألا أتغيب مرة أخرى، وأن أعتذر قبل الموعد إن منعني عذر. وأعلم أن تكرار الغياب يستبعدني من البرنامج.`);
    await expect(prisma.muddakirPledge.update({ where: { id: body.id }, data: { text: "غيره" } })).rejects.toThrow();
    for (const p of [s.boss, s.manager]) expect((await p.call(pledgeGet, undefined, `?id=${body.id}`)).status).toBe(200);
    const guardian = await agent((await createUser(prisma, { roles: [Role.GUARDIAN] })).id);
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: s.studentId, status: "ACTIVE" } });
    for (const p of [s.admin, s.arif, guardian]) expect((await p.call(pledgeGet, undefined, `?id=${body.id}`)).status).toBe(400);
  });

  it("لا يُطلب ممّن أُعيد قبل البدء، ولا ممّن ثبت حضوره", async () => {
    const s = await scene(), id = await restored(s);
    await prisma.setting.updateMany({ where: { key: PLEDGES_START }, data: { value: iso(1) } });
    expect((await mine(s)).pending).toBeNull();
    await prisma.setting.updateMany({ where: { key: PLEDGES_START }, data: { value: iso(-60) } });
    await s.boss.call(absencePost, { action: "attended", id });
    expect((await mine(s)).pending).toBeNull();
  });

  it("السجلّ: الحصاد الماضي والتعهّد للإدارة ومدير مُدَّكِر، والاستبعاد للمستحقّ وحده بلا حذف", async () => {
    const s = await scene(), ref = await restored(s);
    const history = async (p: S["boss"]) => (await p.call<{ hafiz: Record<string, object> }>(historyGet)).body.hafiz?.[s.studentId];
    expect(await history(s.manager)).toMatchObject({ last: "ABSENT", pledge: null, due: false });
    for (const p of [s.admin, s.arif, s.hafiz]) expect((await p.call(historyGet)).status).toBe(403);
    await s.hafiz.call(pledgePost, { ref, strokes: SIGN });
    expect(await s.boss.call(absencePost, { action: "exclude", id: s.studentId })).toMatchObject({ status: 400, body: { key: "excludeNotDue" } });
    await prisma.quranDaySuspension.update({ where: { id: ref }, data: { makeupDate: later(1) } });
    await openQuranDay(s.manager.id, prisma, later(1), true);
    await closeQuranDay(s.manager.id, [s.studentId], prisma, later(1));
    expect(await history(s.boss)).toMatchObject({ due: true });
    expect((await s.manager.call(absencePost, { action: "exclude", id: s.studentId })).status).toBe(403);
    expect((await s.boss.call(absencePost, { action: "exclude", id: s.studentId })).status).toBe(200);
    expect(await prisma.enrollment.count({ where: { studentId: s.studentId, endedAt: null } })).toBe(0);
    expect([await prisma.muddakirFace.count({ where: { studentId: s.studentId } }), await prisma.muddakirPledge.count()]).toEqual([3, 1]);
  });
});

describe("لقاء الأربعاء", () => {
  const mark = (s: S, weeksAgo: number, status: string) => setMeetingAttendance({ actorUserId: s.arif.id, studentId: s.studentId, status }, prisma, later(-7 * weeksAgo));
  const meetingOf = (weeksAgo: number) => meetingWeek(later(-7 * weeksAgo), "WEDNESDAY").weekEnd;
  const give = async (studentId: string, amount: number) => {
    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 1, grantSource: "ADMIN" } });
    await prisma.pointTransaction.create({ data: { studentId, pointItemId: item.id, amount, grantSource: "ADMIN" } });
  };

  it("الأوّل تنبيه، والثاني إيقافٌ حتّى يوقّع وتوافق الإدارة، والثالث مستحقٌّ للاستبعاد، ولا ينزل الرصيد تحت الصفر", async () => {
    const s = await scene();
    await give(s.studentId, 150);
    await mark(s, 3, "ABSENT");
    expect(await points(s.studentId)).toBe(60);
    expect(await myNotices(s.hafiz.id)).toMatchObject([{ kind: "MEETING_WARNED", day: meetingOf(3) }]);
    expect((await s.hafiz.call(todayGet)).status).toBe(200);
    await mark(s, 3, "ABSENT"); // لا يتكرّر
    expect(await points(s.studentId)).toBe(60);

    await mark(s, 2, "ABSENT");
    expect(await points(s.studentId)).toBe(0);
    expect(await s.hafiz.call(todayGet)).toMatchObject({ status: 403, body: { key: "hafizMeetingStopped" } });
    const { pending } = await mine(s);
    expect(pending).toMatchObject({ kind: "MEETING" });
    expect(await s.boss.call(absencePost, { action: "approveMeeting", id: pending!.ref })).toMatchObject({ status: 400, body: { key: "pledgeFirst" } });
    expect((await s.hafiz.call(pledgePost, { ref: pending!.ref, strokes: SIGN })).status).toBe(201);
    expect(await mine(s)).toMatchObject({ pending: null, waiting: true });
    expect((await s.hafiz.call(todayGet)).status).toBe(403); // بانتظار الموافقة
    expect((await s.manager.call(absencePost, { action: "approveMeeting", id: pending!.ref })).status).toBe(403);
    expect((await s.boss.call(absencePost, { action: "approveMeeting", id: pending!.ref })).status).toBe(200);
    expect((await s.hafiz.call(todayGet)).status).toBe(200);
    expect((await suspendedDays(prisma, [s.studentId]))(s.studentId, iso(-14))).toBe(true); // أيّام إيقافه لا تُحسب عليه

    await mark(s, 1, "ABSENT");
    expect((await page(s.boss)).meeting!.rows).toMatchObject([{ studentId: s.studentId, days: [1, 2, 3].map(meetingOf), stop: null, due: true }]);
    expect((await s.hafiz.call(todayGet)).status).toBe(200); // القرار للإدارة
    expect(await kinds(s.boss.id)).toEqual(["MEETING_DUE", "MEETING_PLEDGED", "MEETING_STOPPED"]);
    expect((await s.boss.call(absencePost, { action: "exclude", id: s.studentId })).status).toBe(200);
  });

  it("العذر لا يُعدّ، وتصحيح الحضور يردّ الخصم ويرفع الإيقاف، والفصل الجديد يبدأ العدّ", async () => {
    const s = await scene();
    await give(s.studentId, 500);
    await mark(s, 3, "EXCUSED");
    expect(await points(s.studentId)).toBe(500);
    await mark(s, 2, "ABSENT");
    await mark(s, 1, "ABSENT");
    expect(await points(s.studentId)).toBe(320);
    await mark(s, 1, "PRESENT");
    expect(await points(s.studentId)).toBe(410);
    expect((await s.hafiz.call(todayGet)).status).toBe(200);
    expect(await kinds(s.boss.id)).toEqual([]);
    expect(await s.manager.call(absencePost, { action: "term", date: iso(-90) })).toMatchObject({ status: 400, body: { key: "termDateInvalid" } });
    expect((await s.manager.call(absencePost, { action: "term", date: iso(-1) })).status).toBe(200);
    expect((await page(s.manager)).meeting).toMatchObject({ term: iso(-1), rows: [] });
  });

  it("لا أثر لما قبل البدء", async () => {
    const s = await scene();
    await give(s.studentId, 100);
    await prisma.setting.updateMany({ where: { key: PLEDGES_START }, data: { value: iso(1) } });
    await mark(s, 0, "ABSENT");
    expect([await points(s.studentId), await kinds(s.hafiz.id)]).toEqual([100, []]);
  });
});

describe("التذكير", () => {
  it("قبل اللقاء بيوم، وقبل الحصاد بثلاثةٍ ثمّ بيوم، ولا يتكرّر، ويُطوى ما فات أو تغيّر", async () => {
    const s = await scene();
    const next = (day: string) => prisma.setting.upsert({ where: { programId_key: { programId, key: "nextQuranDay" } }, create: { programId, key: "nextQuranDay", value: day }, update: { value: day } });
    const seen = async (now: Date) => { await addReminders(s.hafiz.id, prisma, now); await addReminders(s.hafiz.id, prisma, now); return (await myNotices(s.hafiz.id)).filter((n) => n.kind.endsWith("_SOON")).map((n) => `${n.kind} ${n.day}`).sort(); };
    const tuesday = new Date("2027-02-02T09:00:00Z");
    expect(await seen(tuesday)).toEqual(["MEETING_SOON 2027-02-03"]);
    expect(await seen(new Date("2027-02-03T09:00:00Z"))).toEqual([]);
    await next("2027-02-08");
    expect(await seen(new Date("2027-02-04T09:00:00Z"))).toEqual([]);
    expect(await seen(new Date("2027-02-05T09:00:00Z"))).toEqual(["HASAD_SOON 2027-02-08"]);
    await prisma.muddakirNotice.updateMany({ data: { seenAt: new Date() } });
    expect(await seen(new Date("2027-02-06T09:00:00Z"))).toEqual([]); // علم به
    expect(await seen(new Date("2027-02-07T09:00:00Z"))).toEqual(["HASAD_SOON 2027-02-08"]);
    await next("2027-03-20");
    expect(await seen(new Date("2027-02-07T10:00:00Z"))).toEqual([]);
  });
});
