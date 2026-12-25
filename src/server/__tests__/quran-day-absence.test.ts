import { randomUUID } from "node:crypto";
import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as admin, POST as decide } from "@/app/api/muddakir/quran-day/absence/route";
import { GET as mine, POST as write } from "@/app/api/muddakir/quran-day/mine/route";
import { GET as dayRecord } from "@/app/api/muddakir/quran-day/record/route";
import { GET as dayScreen, POST as setDay } from "@/app/api/muddakir/quran-day/route";
import { GET as todayScreen } from "@/app/api/muddakir/today/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { muddakirDayMarks } from "../gamification/day-marks";
import { getDayStatus } from "../muddakir-day";
import { ingestEvents } from "../muddakir-events";
import { hafizDays } from "../muddakir-history";
import { assignToListener, listenerView } from "../muddakir-listeners";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { closeQuranDay, closingPreview, openQuranDay, recordQuranDay } from "../quran-day";
import type { AbsenceView, MyQuranDay } from "../quran-day-absence";
import type { QuranDayRecord } from "../quran-day-record";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => {
  await resetDb();
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id;
});
afterAll(() => prisma.$disconnect());

const DAY = 86_400_000;
const iso = (days: number) => makkahDayDate(new Date(Date.now() + days * DAY));
type Person = { id: string; headers: HeadersInit };
const headersOf = async (authId: string) => ({ authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" });
async function person(roles: Role[] = [], staff?: MuddakirStaffRole): Promise<Person> {
  const authId = `quran-absence-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, headers: await headersOf(authId) };
}
/** حافظٌ له محفوظ. */
async function hafiz(pages = 11) {
  const { user, student } = await createStudent(prisma);
  const authId = `quran-absence-${++seq}`;
  await prisma.user.update({ where: { id: user.id }, data: { authId } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId, startedAt: new Date(Date.now() - 20 * DAY) } });
  await prisma.muddakirFace.createMany({ data: Array.from({ length: pages }, (_, i) => ({ studentId: student.id, page: i + 1, state: "IN_REVIEW" as const })) });
  return { id: user.id, studentId: student.id, name: user.nameAsInId, headers: await headersOf(authId) };
}
async function guardianOf(studentId: string) {
  const g = await person([Role.GUARDIAN]);
  await prisma.guardianLink.create({ data: { guardianId: g.id, studentId, status: "ACTIVE" } });
  return g;
}
const req = (p: { headers: HeadersInit }, body?: object, q = "") => new Request(`http://t/${q}`, { headers: p.headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
const result = async (r: Response) => [r.status, ((await r.json()) as { key?: string }).key ?? null];
const apologise = (p: Person, text = "سفرٌ تجريبيّ") => write(req(p, { action: "apologise", text }));
const excuse = (p: Person, text = "عذرٌ تجريبيّ") => write(req(p, { action: "excuse", text }));
const view = async (p: Person) => (await (await admin(req(p))).json()) as AbsenceView;
const my = async (p: Person) => (await (await mine(req(p))).json()) as MyQuranDay;
const mark = (dayId: string, studentId: string, type = "DONE", when = new Date()) => ({ clientEventId: randomUUID(), type, occurredAt: when.toISOString(), payload: { dayId, studentId, hizb: 1 } });
const names = async () => (await closingPreview()).map((r) => r.studentId).sort();

async function scene(count = 1) {
  const boss = await person([Role.SUPER_ADMIN]), manager = await person([], "MANAGER"), l = await person();
  await prisma.muddakirListener.create({ data: { userId: l.id, inviteId: "i" } });
  const list = [];
  for (let i = 0; i < count; i++) list.push(await hafiz());
  await assignToListener(manager.id, l.id, list.map((h) => h.studentId));
  return { boss, manager, l, list, h: list[0]! };
}
/** حافظٌ موقوفٌ لغيابه. */
async function suspended() {
  const x = await scene(), day = await openQuranDay(x.manager.id);
  await closeQuranDay(x.manager.id, [x.h.studentId]);
  return { ...x, day, id: (await prisma.quranDaySuspension.findFirstOrThrow()).id };
}

describe("الاعتذار قبل اليوم", () => {
  it("من الحافظ نفسه وحده، ولا يتكرّر، ولا يُقدَّم واليوم مفتوح", async () => {
    const { boss, manager, l, h, list: [, b] } = await scene(2), g = await guardianOf(h.studentId);
    for (const p of [boss, manager, l, g]) {
      expect((await mine(req(p))).status).toBe(403);
      expect((await write(req(p, { action: "apologise", studentId: h.studentId, text: "سبب" }))).status).toBe(403);
    }
    // معرّف غيره في الطلب لا أثر له
    expect((await write(req(b!, { action: "apologise", studentId: h.studentId, text: "سبب" }))).status).toBe(200);
    expect((await prisma.quranDayApology.findMany()).map((a) => a.studentId)).toEqual([b!.studentId]);
    expect(await result(await apologise(h, "  "))).toEqual([400, "quranDayReasonRequired"]);
    expect((await apologise(h)).status).toBe(200);
    expect(await result(await apologise(h))).toEqual([400, "quranDayApologyExists"]);
    expect(await my(h)).toMatchObject({ apology: { status: "PENDING" }, canApologise: false });
    await prisma.quranDayApology.deleteMany();
    await openQuranDay(manager.id);
    expect(await result(await apologise(b!))).toEqual([400, "quranDayOpenNow"]);
  });

  it("إدارة المنصّة وحدها تقرأ السبب وتبتّ، ومدير البرنامج يطّلع على الحال", async () => {
    const { boss, manager, l, h } = await scene();
    await apologise(h, "سببٌ لا يراه المدير");
    const { id } = await prisma.quranDayApology.findFirstOrThrow();
    expect((await view(boss)).apologies[0]).toMatchObject({ status: "PENDING", reason: "سببٌ لا يراه المدير" });
    const seen = await view(manager);
    expect([seen.admin, seen.apologies[0]!.name, seen.apologies[0]!.reason]).toEqual([false, h.name, null]);
    expect(JSON.stringify(seen)).not.toContain("سببٌ لا يراه المدير");
    for (const p of [l, h, await person([Role.TEACHER]), await person([], "ADMIN"), await guardianOf(h.studentId)]) {
      expect((await admin(req(p))).status).toBe(403);
      expect((await decide(req(p, { action: "accept", id }))).status).toBe(403);
    }
    expect((await decide(req(manager, { action: "accept", id }))).status).toBe(403);
    expect((await decide(req(boss, { action: "reject", id }))).status).toBe(200);
    expect(await result(await decide(req(boss, { action: "accept", id })))).toEqual([400, "quranDayDecided"]);
    expect(await my(h)).toMatchObject({ apology: { status: "REJECTED" }, canApologise: true });
    expect((await apologise(h)).status).toBe(200);
  });
});

describe("قائمة الإغلاق والإيقاف", () => {
  it("تضمّ من لم يُسمَّع له وليس له اعتذارٌ مقبول وحدهم", async () => {
    const { boss, manager, l, list } = await scene(6);
    const [absent, accepted, pending, heard, undone, empty] = list as [typeof list[0], typeof list[0], typeof list[0], typeof list[0], typeof list[0], typeof list[0]];
    await hafiz(); // غير مسندٍ لأحد
    await prisma.muddakirFace.deleteMany({ where: { studentId: empty!.studentId } });
    for (const h of [accepted!, pending!]) await apologise(h);
    await decide(req(boss, { action: "accept", id: (await prisma.quranDayApology.findFirstOrThrow({ where: { studentId: accepted!.studentId } })).id }));
    const day = await openQuranDay(manager.id), error = mark(day, undone!.studentId, "ERROR");
    await recordQuranDay(l.id, [mark(day, heard!.studentId), error, { ...mark(day, undone!.studentId, "UNDO"), payload: { dayId: day, studentId: undone!.studentId, hizb: 1, targetId: error.clientEventId } }]);
    const expected = [absent!, pending!, undone!].map((h) => h.studentId).sort();
    const rows = (await (await dayScreen(req(manager, undefined, "?closing=1"))).json()) as { studentId: string; apologyPending: boolean }[];
    expect(rows.map((r) => r.studentId).sort()).toEqual(expected);
    expect(rows.filter((r) => r.apologyPending).map((r) => r.studentId)).toEqual([pending!.studentId]);
    // من لم يُؤكَّد لا يُوقَف، واليوم يبقى مفتوحاً
    expect(await result(await setDay(req(manager, { action: "close", confirmed: expected.slice(1) })))).toEqual([400, "quranDayListChanged"]);
    expect([await prisma.quranDaySuspension.count(), await prisma.quranDay.count({ where: { closedAt: null } })]).toEqual([0, 1]);
    // ومن سُمّع له بعد العرض لا يُوقَف وإن أُكّد
    await recordQuranDay(l.id, [mark(day, absent!.studentId)]);
    expect((await setDay(req(manager, { action: "close", confirmed: expected }))).status).toBe(200);
    expect((await prisma.quranDaySuspension.findMany()).map((x) => x.studentId).sort()).toEqual([pending!, undone!].map((h) => h.studentId).sort());
    // الاعتذار ليومٍ واحد
    expect(await prisma.quranDayApology.count({ where: { dayId: null } })).toBe(0);
  });

  it("غير المدير لا يرى القائمة", async () => {
    const { l, h } = await scene();
    for (const p of [l, h]) expect((await dayScreen(req(p, undefined, "?closing=1"))).status).toBe(403);
  });

  it("تسميعٌ وقع قبل الإغلاق ووصل بعده يرفع الإيقاف", async () => {
    const { l, h, day } = await suspended();
    await recordQuranDay(l.id, [mark(day, h.studentId, "DONE", new Date(Date.now() - 60_000))]);
    expect(await prisma.quranDaySuspension.findFirst()).toMatchObject({ decision: "ATTENDED" });
    expect((await my(h)).suspension).toBeNull();
  });
});

describe("الموقوف", () => {
  it("شاشته مغلقة برسالتها، ولا يُسمَّع له، وما ضغطه قبل الإيقاف محفوظ", async () => {
    const { manager, l, h } = await suspended();
    expect(await result(await todayScreen(req(h)))).toEqual([403, "hafizSuspended"]);
    await openQuranDay(manager.id);
    expect((await listenerView(l.id)).hafiz).toEqual([]);
    const press = (when: number) => ({ clientEventId: randomUUID(), type: "RIBAT_DONE", occurredAt: new Date(Date.now() + when).toISOString(), payload: null });
    const before = press(-60_000), after = press(1000);
    await expect(ingestEvents({ actorUserId: h.id, events: [before, after] })).rejects.toMatchObject({ key: "hafizSuspended" });
    expect((await prisma.muddakirEvent.findMany()).map((e) => e.clientEventId)).toEqual([before.clientEventId]);
  });

  it("يكتب عذره بنفسه مرّة، ولا يكتبه غيره، ولا يقرؤه مدير البرنامج", async () => {
    const { boss, manager, h } = await suspended(), g = await guardianOf(h.studentId);
    for (const p of [g, manager, boss]) expect((await write(req(p, { action: "excuse", studentId: h.studentId, text: "عذر" }))).status).toBe(403);
    expect((await excuse(h, "عذرٌ سرّيّ")).status).toBe(200);
    expect(await result(await excuse(h))).toEqual([400, "quranDayDecided"]);
    expect((await view(boss)).suspended[0]).toMatchObject({ hasExcuse: true, excuse: "عذرٌ سرّيّ", summary: { absent: 1, suspended: 1 } });
    const seen = await view(manager), record = await (await dayRecord(req(manager, undefined, `?student=${h.studentId}`))).json();
    expect(seen.suspended[0]).toMatchObject({ name: h.name, hasExcuse: true, excuse: null });
    expect(JSON.stringify([seen, record])).not.toContain("عذرٌ سرّيّ");
  });
});

describe("قرار الإدارة", () => {
  it("مدير البرنامج لا يعيد ولا يفصل", async () => {
    const { manager, h, id } = await suspended();
    for (const p of [manager, h]) for (const body of [{ action: "restore", id }, { action: "expel", id, reason: "سبب" }]) expect((await decide(req(p, body))).status).toBe(403);
    expect(await prisma.quranDaySuspension.count({ where: { decision: null } })).toBe(1);
  });

  it("«إعادته» بلا موعد: يُرفع الإيقاف وينتظر، والمدير يحدّد الموعد والمسمّع", async () => {
    const { boss, manager, l, h, id } = await suspended();
    expect((await decide(req(boss, { action: "restore", id }))).status).toBe(200);
    expect(await result(await decide(req(boss, { action: "expel", id, reason: "سبب" })))).toEqual([400, "quranDayDecided"]);
    expect(await my(h)).toMatchObject({ suspension: null, makeup: { date: null } });
    expect((await result(await todayScreen(req(h))))[1]).not.toBe("hafizSuspended");
    expect((await view(manager)).owed).toMatchObject([{ id, studentId: h.studentId, makeupDate: null, listenerId: l.id }]);
    // بانتظار موعده: لا يُسأل في يومٍ عاديّ، واعتذاره يبقى لموعده
    await openQuranDay(manager.id);
    expect(await names()).toEqual([]);
    await closeQuranDay(manager.id);

    const other = await hafiz(), l2 = await person(), stopped = await person();
    await prisma.muddakirListener.createMany({ data: [{ userId: l2.id, inviteId: "i" }, { userId: stopped.id, inviteId: "i", stoppedAt: new Date() }] });
    await assignToListener(manager.id, l2.id, [other.studentId]);
    const schedule = (p: Person, date: unknown, listenerId: unknown = l2.id) => decide(req(p, { action: "schedule", id, date, listenerId }));
    for (const p of [l, h, await person([], "ADMIN"), await guardianOf(h.studentId)]) expect((await schedule(p, iso(0))).status).toBe(403);
    for (const date of [undefined, "2026-02-31", iso(-1)]) expect(await result(await schedule(manager, date))).toEqual([400, "quranDayMakeupDate"]);
    expect(await result(await schedule(manager, iso(0), stopped.id))).toEqual([400, "listenerIsStopped"]);
    expect((await schedule(manager, iso(0))).status).toBe(200);
    expect(await my(h)).toMatchObject({ makeup: { date: iso(0) } });
    // انتقل إلى المسمّع المختار، وبقي معه من كان عنده
    expect((await prisma.muddakirListening.findMany({ where: { listenerUserId: l2.id, endedAt: null } })).map((a) => a.studentId).sort()).toEqual([h.studentId, other.studentId].sort());

    const day = await openQuranDay(manager.id, prisma, new Date(), true);
    expect(await names()).toEqual([h.studentId]); // غيره لا يُسأل في التعويضيّ
    await recordQuranDay(l2.id, [mark(day, h.studentId)]);
    expect(await closeQuranDay(manager.id)).toBe(0);
    expect((await my(h)).makeup).toBeNull();
    expect(await result(await schedule(manager, iso(1)))).toEqual([400, "quranDayDecided"]);
  });

  it("من غاب عن التعويضيّ تتكرّر عليه الإجراءات، واعتذاره لموعده لا يستهلكه يومٌ قبله", async () => {
    const { boss, manager, l, h, id } = await suspended();
    await decide(req(boss, { action: "restore", id, reason: "عذرٌ مقبول" }));
    await decide(req(manager, { action: "schedule", id, date: iso(5), listenerId: l.id }));
    await apologise(h);
    await openQuranDay(manager.id, prisma, new Date(Date.now() + 2 * DAY));
    expect(await names()).toEqual([]);
    await closeQuranDay(manager.id);
    expect((await my(h)).apology).toEqual({ status: "PENDING" });
    await openQuranDay(manager.id, prisma, new Date(Date.now() + 5 * DAY), true);
    expect(await names()).toEqual([h.studentId]);
    expect(await closeQuranDay(manager.id, [h.studentId])).toBe(1);
    expect(await my(h)).toMatchObject({ suspension: { excuseSent: false }, makeup: null });
    expect((await excuse(h)).status).toBe(200);
  });

  it("«فصله» بسببٍ ينهي التحاقه، وسجلّه باقٍ", async () => {
    const { boss, h, id } = await suspended();
    expect(await result(await decide(req(boss, { action: "expel", id, reason: " " })))).toEqual([400, "quranDayReasonRequired"]);
    expect((await decide(req(boss, { action: "expel", id, reason: "غيابٌ متكرّر" }))).status).toBe(200);
    expect([await prisma.enrollment.count({ where: { studentId: h.studentId } }), await prisma.enrollment.count({ where: { studentId: h.studentId, endedAt: null } })]).toEqual([1, 0]);
    expect((await prisma.student.findUniqueOrThrow({ where: { id: h.studentId } })).state).toBe("WITHDRAWN");
    expect(await prisma.muddakirFace.count({ where: { studentId: h.studentId } })).toBe(11);
    expect((await view(boss)).decided[0]).toMatchObject({ decision: "EXPELLED", reason: "غيابٌ متكرّر" });
  });
});

describe("سجلّ الأيّام القرآنيّة", () => {
  it("كلّ يومٍ وحاله وأحزابه وأعذاره والقرار ومن اتّخذه، وخلاصته، ولا يتغيّر به شيء", async () => {
    const { boss, manager, l, h } = await scene();
    const start = (n: number, makeup = false) => openQuranDay(manager.id, prisma, new Date(Date.now() + n * DAY), makeup);
    // ١ حضر
    const d1 = await start(-9);
    await recordQuranDay(l.id, [mark(d1, h.studentId, "ERROR"), mark(d1, h.studentId)]);
    await closeQuranDay(manager.id);
    // ٢ اعتذر
    await apologise(h, "سفرٌ خاصّ");
    await decide(req(boss, { action: "accept", id: (await prisma.quranDayApology.findFirstOrThrow()).id }));
    await start(-6);
    await closeQuranDay(manager.id);
    // ٣ غاب وأُعيد
    await start(-3);
    await closeQuranDay(manager.id, [h.studentId]);
    await excuse(h, "نومٌ خاصّ");
    const { id } = await prisma.quranDaySuspension.findFirstOrThrow();
    await decide(req(boss, { action: "restore", id, reason: "أوّل مرّة" }));
    await decide(req(manager, { action: "schedule", id, date: iso(0), listenerId: l.id }));
    // ٤ تعويضيّ حضره
    const d4 = await start(0, true);
    await recordQuranDay(l.id, [mark(d4, h.studentId)]);
    await closeQuranDay(manager.id);

    const read = async (p: Person) => (await (await dayRecord(req(p, undefined, `?student=${h.studentId}`))).json()) as QuranDayRecord;
    const rows = async () => JSON.stringify([await prisma.quranDayEvent.findMany(), await prisma.quranDaySuspension.findMany(), await prisma.quranDayApology.findMany()]);
    const before = await rows(), r = await read(boss);
    expect(r.days.map((d) => [d.status, d.makeup])).toEqual([["ATTENDED", true], ["ABSENT", false], ["APOLOGISED", false], ["ATTENDED", false]]);
    expect(r.summary).toEqual({ attended: 2, apologised: 1, absent: 1, suspended: 1 });
    expect(r.days[3]!.hizbs).toMatchObject([{ hizb: 1, errors: 1, doubts: 0, status: "done" }]);
    const by = (await prisma.user.findUniqueOrThrow({ where: { id: boss.id } })).nameAsInId;
    expect(r.days[2]!.apologies).toMatchObject([{ status: "ACCEPTED", reason: "سفرٌ خاصّ", by }]);
    expect(r.days[1]!.suspension).toMatchObject({ decision: "RESTORED", excuse: "نومٌ خاصّ", reason: "أوّل مرّة", by, makeupDate: iso(0) });
    // مدير البرنامج: السجلّ كلّه بلا نصوص الأعذار
    const seen = await read(manager);
    expect([seen.summary, seen.days.map((d) => d.status)]).toEqual([r.summary, r.days.map((d) => d.status)]);
    expect(JSON.stringify(seen)).not.toMatch(/سفرٌ خاصّ|نومٌ خاصّ/);
    for (const p of [l, h, await person([Role.TEACHER]), await person([], "ADMIN"), await guardianOf(h.studentId)]) expect((await dayRecord(req(p, undefined, `?student=${h.studentId}`))).status).toBe(403);
    expect(await rows()).toBe(before);
  });
});

describe("أيّام الإيقاف لا تُحسب تقصيراً", () => {
  it("من يوم إيقافه إلى يوم إعادته، وما قبله وبعده كما هو، ولا يتغيّر سجلّه", async () => {
    const { h, id } = await suspended();
    const at = (n: number) => new Date(`${iso(n)}T12:00:00+03:00`), date = (n: number) => new Date(`${iso(n)}T00:00:00.000Z`);
    await prisma.muddakirDay.create({ data: { studentId: h.studentId, dayDate: date(-9), status: "COMPLETE", completedAt: at(-9) } });
    const rows = async () => JSON.stringify([await prisma.muddakirDay.findMany(), await prisma.muddakirEvent.findMany(), await prisma.muddakirProfile.findMany(), await prisma.enrollment.findMany()]);
    const before = await rows();
    await prisma.quranDaySuspension.update({ where: { id }, data: { suspendedAt: at(-6), decidedAt: at(-3), decision: "RESTORED" } });
    const now = new Date();
    const status = async (n: number) => (await getDayStatus(prisma, h.studentId, iso(n), now));
    expect([await status(-7), await status(-6), await status(-4), await status(-3), await status(-2)]).toEqual(["SHORTFALL", "EXCUSED", "EXCUSED", "EXCUSED", "SHORTFALL"]);
    const days = new Map((await hafizDays(h.studentId, null, prisma, now)).map((d) => [d.date, d.status]));
    expect([-7, -6, -5, -4, -3, -2].map((n) => days.get(iso(n)))).toEqual(["UNRECORDED", "EXCUSED", "EXCUSED", "EXCUSED", "EXCUSED", "UNRECORDED"]);
    const marks = new Map((await muddakirDayMarks(h.studentId, prisma, iso(0))).map((d) => [d.date, d.status]));
    expect([-9, -7, -6, -3, -2].map((n) => marks.get(iso(n)))).toEqual(["COMPLETE", "SHORTFALL", "EXCUSED", "EXCUSED", "SHORTFALL"]);
    expect(await rows()).toBe(before);
  });
});
