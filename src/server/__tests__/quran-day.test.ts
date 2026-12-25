import { randomUUID } from "node:crypto";
import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { POST as send } from "@/app/api/listener/events/route";
import { GET as myScreen } from "@/app/api/listener/route";
import { GET as report, POST as setDay } from "@/app/api/muddakir/quran-day/route";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { loadHizb } from "../muddakir-order";
import { assignToListener, listenerView, setListenerStopped } from "../muddakir-listeners";
import { closeQuranDay, openQuranDay, quranDayReport, recordQuranDay } from "../quran-day";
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

async function person(roles: Role[] = [], staff?: MuddakirStaffRole) {
  const authId = `quran-session-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, name: user.nameAsInId, headers: { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" } };
}
async function listener() {
  const p = await person();
  await prisma.muddakirListener.create({ data: { userId: p.id, inviteId: "i" } });
  return p;
}
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
async function hafiz(pages: number[]) {
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId } });
  await prisma.muddakirFace.createMany({ data: pages.map((page) => ({ studentId: student.id, page, state: "IN_REVIEW" as const })) });
  return { id: student.id, name: user.nameAsInId };
}
const at = (min: number) => new Date(Date.now() + min * 60_000);
const ev = (dayId: string, studentId: string, hizb: number, type: string, extra: object = {}, when = new Date()) =>
  ({ clientEventId: randomUUID(), type, occurredAt: when.toISOString(), payload: { dayId, studentId, hizb, ...extra } });
const req = (h: HeadersInit, body?: object, q = "") => new Request(`http://t/${q}`, { headers: h, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
/** مديرٌ ومسمّعٌ وحافظٌ مسندٌ إليه، واليوم مفتوح. */
async function scene(pages = span(1, 31)) {
  const m = await person([], "MANAGER"), l = await listener(), h = await hafiz(pages);
  await assignToListener(m.id, l.id, [h.id]);
  return { m, l, h, day: await openQuranDay(m.id) };
}
const row = async (id: string, hizb: number, day: string | null = null) => (await quranDayReport(day)).hafiz.find((x) => x.studentId === id)!.hizbs.find((z) => z.hizb === hizb)!;

describe("الأجزاء والأحزاب", () => {
  it("ستّون حزباً تغطّي المصحف بلا تداخل، بحدود البيانات المعتمدة", async () => {
    const all = await loadHizb(prisma);
    expect(all).toHaveLength(60);
    expect(all.flatMap((h) => span(h.startPage, h.endPage))).toEqual(span(1, 604));
    expect(all.every((h) => h.juz === Math.ceil(h.hizb / 2))).toBe(true);
    expect(all[1]).toMatchObject({ hizb: 2, juz: 1, surah: 2, ayah: 75 });
  });

  it("محفوظ الحافظ وحده، والحزب الناقص بما حُفظ منه", async () => {
    const { l } = await scene([...span(22, 26), ...span(582, 604)]);
    const [h] = (await listenerView(l.id)).hafiz;
    expect(h!.hizbs!.map(({ hizb, juz, ranges }) => ({ hizb, juz, ranges }))).toEqual([
      { hizb: 3, juz: 2, ranges: [[22, 26]] }, { hizb: 59, juz: 30, ranges: [[582, 591]] }, { hizb: 60, juz: 30, ranges: [[592, 604]] },
    ]);
  });
});

describe("الفتح والإغلاق", () => {
  it("للمدير وإدارة المنصّة وحدهم، وكذلك التقرير", async () => {
    const status = async (p: { headers: HeadersInit }) => [(await setDay(req(p.headers, { action: "open" }))).status, (await report(req(p.headers))).status];
    for (const p of [await person([], "MANAGER"), await person([Role.SUPER_ADMIN]), await person([Role.CIRCLE_MANAGER])]) expect(await status(p)).toEqual([200, 200]);
    for (const p of [await listener(), await person([], "ADMIN"), await person([], "SUPERVISOR"), await person([], "EXAMINER"), await person([Role.TEACHER]), await person([Role.GUARDIAN])]) expect(await status(p)).toEqual([403, 403]);
    expect(await prisma.quranDay.count({ where: { closedAt: null } })).toBe(1);
  });

  it("المغلق بلا جلسات؛ وإعادة فتحه في يومه تُكمله، وفي غيره يومٌ جديد", async () => {
    const { m, l, h, day } = await scene();
    await recordQuranDay(l.id, [ev(day, h.id, 1, "ERROR")]);
    await closeQuranDay(m.id);
    const closed = await listenerView(l.id);
    expect([closed.dayId, closed.hafiz[0]!.hizbs]).toEqual([null, undefined]);
    expect(await openQuranDay(m.id)).toBe(day);
    expect((await listenerView(l.id)).hafiz[0]!.events).toHaveLength(1);
    await closeQuranDay(m.id);
    const next = await openQuranDay(m.id, prisma, at(3 * 1440));
    expect(next).not.toBe(day);
    expect((await listenerView(l.id)).hafiz[0]!.events).toEqual([]);
    expect((await row(h.id, 1, day)).errors).toBe(1);
  });
});

describe("الضغطات", () => {
  it("إعادة الإرسال لا تكرّر، والتقرير يعدّ ويذكر الحال والمسمّع والملاحظة", async () => {
    const { l, h, day } = await scene();
    const d1 = ev(day, h.id, 1, "DOUBT"), d2 = ev(day, h.id, 1, "DOUBT");
    const batch = [ev(day, h.id, 1, "ERROR"), ev(day, h.id, 1, "RECOVERED", { targetId: d1.clientEventId }), d1, d2, ev(day, h.id, 1, "MISSED", { targetId: d2.clientEventId }), ev(day, h.id, 1, "NOTE", { text: "ملاحظة تجريبيّة" }), ev(day, h.id, 1, "DONE"), ...span(1, 4).map(() => ev(day, h.id, 2, "ERROR"))];
    for (let i = 0; i < 2; i++) expect(await (await send(req(l.headers, { events: batch }))).json()).toEqual({ rejected: [] });
    expect(await prisma.quranDayEvent.count()).toBe(batch.length);
    expect(await row(h.id, 1)).toMatchObject({ errors: 2, doubts: 1, status: "done", note: "ملاحظة تجريبيّة", listeners: [l.name] });
    expect(await row(h.id, 2)).toMatchObject({ errors: 4, status: "stopped" });
    expect(await row(h.id, 3)).toMatchObject({ errors: 0, status: "new", listeners: [] });
  });

  it("تُرفض لغير المسند إليه، ولغير محفوظه، وللتالف، دون أن تعطّل ما سواها", async () => {
    const { l, h, day } = await scene(span(1, 11)), other = await hafiz(span(1, 11));
    const good = ev(day, h.id, 1, "ERROR");
    const bad = [ev(day, other.id, 1, "ERROR"), ev(day, h.id, 2, "ERROR"), ev(day, h.id, 1, "OTHER"), ev("none", h.id, 1, "ERROR"), ev(day, h.id, 1, "UNDO"), ev(day, h.id, 1, "MISSED", { targetId: good.clientEventId })];
    const { rejected } = await recordQuranDay(l.id, [bad[0]!, good, ...bad.slice(1), null]);
    expect(new Set(rejected)).toEqual(new Set([...bad.map((b) => b.clientEventId), ""]));
    expect((await prisma.quranDayEvent.findMany()).map((e) => e.id)).toEqual([good.clientEventId]);
  });

  it("غير المسمّع والموقوف ممنوعان", async () => {
    const { m, l, h, day } = await scene();
    const body = { events: [ev(day, h.id, 1, "ERROR")] };
    expect((await send(req(m.headers, body))).status).toBe(403);
    await setListenerStopped(m.id, l.id, true);
    expect((await send(req(l.headers, body))).status).toBe(403);
    expect(await prisma.quranDayEvent.count()).toBe(0);
  });

  it("ما وقع قبل الإغلاق ثمّ تأخّر بانقطاع الشبكة يُقبل، وما وقع بعده يُرفض", async () => {
    const { m, l, h, day } = await scene();
    await closeQuranDay(m.id, [h.id]);
    const late = ev(day, h.id, 1, "ERROR", {}, at(-1)), after = ev(day, h.id, 1, "ERROR", {}, at(10));
    expect(await recordQuranDay(l.id, [late, after])).toEqual({ rejected: [after.clientEventId] });
    expect((await row(h.id, 1)).errors).toBe(1);
  });
});

describe("نقل الحافظ إلى مسمّعٍ آخر", () => {
  it("يكمل من حيث توقّف، ويحسم شكّ الأوّل، ولا يتراجع عن ضغطاته، ويُذكر الاثنان", async () => {
    const { m, l, h, day } = await scene(), b = await listener();
    const error = ev(day, h.id, 1, "ERROR"), doubt = ev(day, h.id, 1, "DOUBT");
    await recordQuranDay(l.id, [error, doubt]);
    await assignToListener(m.id, b.id, [h.id]);
    expect((await listenerView(l.id)).hafiz).toEqual([]);
    const screen = (await (await myScreen(req(b.headers))).json()) as { hafiz: { events: { id: string; mine: boolean }[] }[] };
    expect(screen.hafiz[0]!.events.map((e) => [e.id, e.mine])).toEqual([[error.clientEventId, false], [doubt.clientEventId, false]]);
    expect(JSON.stringify(screen)).not.toContain(l.name);

    const undo = ev(day, h.id, 1, "UNDO", { targetId: error.clientEventId });
    expect((await recordQuranDay(b.id, [ev(day, h.id, 1, "RECOVERED", { targetId: doubt.clientEventId }), undo, ev(day, h.id, 1, "ERROR")])).rejected).toEqual([undo.clientEventId]);
    // ضغطةٌ للأوّل قبل النقل وصلت بعده تُحسب، وما بعد النقل لا
    const kept = ev(day, h.id, 1, "ERROR", {}, at(-1)), gone = ev(day, h.id, 1, "ERROR", {}, at(10));
    expect((await recordQuranDay(l.id, [kept, gone])).rejected).toEqual([gone.clientEventId]);
    expect(await row(h.id, 1)).toMatchObject({ errors: 3, doubts: 1, status: "active", listeners: [l.name, b.name] });
  });
});

it("ورد الحافظ ومحفوظه لا يتغيّران", async () => {
  const { m, l, h, day } = await scene();
  const snapshot = async () => JSON.stringify([
    await prisma.muddakirFace.findMany({ orderBy: { id: "asc" } }), await prisma.muddakirProfile.findMany(), await prisma.muddakirEvent.count(), await prisma.enrollment.findMany(),
  ]);
  const before = await snapshot();
  await recordQuranDay(l.id, [...span(1, 4).map(() => ev(day, h.id, 1, "ERROR")), ev(day, h.id, 2, "DONE")]);
  await closeQuranDay(m.id);
  expect(await snapshot()).toBe(before);
});
