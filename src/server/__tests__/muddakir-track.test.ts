import { randomUUID } from "node:crypto";
import { MuddakirRequestType, MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as noticesOf, PATCH as gotIt } from "@/app/api/muddakir/notices/route";
import { GET as inbox } from "@/app/api/muddakir/requests/route";
import { GET as listed, POST as act } from "@/app/api/muddakir/track/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { ingestEvents } from "../muddakir-events";
import type { Notice } from "../muddakir-notice";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { createRequest, decideRequest, setMuddakirStaffRoles } from "../muddakir-requests";
import type { TrackRequestRow } from "../muddakir-track";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => { await resetDb(); programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id; });
afterAll(() => prisma.$disconnect());

const tomorrow = () => makkahDayDate(new Date(Date.now() + 86_400_000));
type Person = { id: string; headers: HeadersInit };
const headersOf = async (authId: string) => ({ authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" });
async function person(roles: Role[] = [], staff?: MuddakirStaffRole): Promise<Person> {
  const authId = `track-${++seq}`, user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, headers: await headersOf(authId) };
}
async function hafiz(supervisorId?: string) {
  const { user, student } = await createStudent(prisma), authId = `track-${++seq}`;
  await prisma.user.update({ where: { id: user.id }, data: { authId } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId } });
  if (supervisorId) await prisma.muddakirSupervision.create({ data: { studentId: student.id, supervisorId } });
  return { id: user.id, studentId: student.id, name: user.nameAsInId, headers: await headersOf(authId) };
}
const req = (p: Person, body?: object, method = "POST") => new Request("http://t/", { headers: p.headers, ...(body ? { method, body: JSON.stringify(body) } : {}) });
const send = async (p: Person, body: object) => { const r = await act(req(p, body)); return [r.status, ((await r.json()) as { key?: string }).key ?? null]; };
const notices = async (p: Person) => ((await (await noticesOf(req(p))).json()) as { notices: Notice[] }).notices;
const kinds = async (p: Person) => (await notices(p)).map((n) => n.kind);
const list = async (p: Person) => ((await (await listed(req(p))).json()) as { requests: TrackRequestRow[] }).requests;
const ask = (h: { id: string }, track: number, clientEventId = randomUUID()) => ingestEvents({ actorUserId: h.id, events: [{ clientEventId, type: "TRACK_CHANGE_REQUEST", occurredAt: new Date().toISOString(), payload: { track } }] });
const profile = (studentId: string) => prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId }, select: { track: true, pendingTrack: true, effectiveFrom: true } });

async function scene() {
  const boss = await person([Role.SUPER_ADMIN]), manager = await person([], "MANAGER"), sup = await person([], "SUPERVISOR"), other = await person([], "SUPERVISOR"), admin = await person([], "ADMIN");
  return { boss, manager, sup, other, admin, h: await hafiz(sup.id) };
}

describe("طلب الحافظ", () => {
  it("يصل المدير مرّةً ولو أُعيد إرساله، والمشرف يكتب رأيه ولا يعتمد، والقبول يبدأ من الغد ويُعلم الاثنين", async () => {
    const { boss, manager, sup, other, admin, h } = await scene(), id = randomUUID();
    await ask(h, 2, id); await ask(h, 2, id);
    expect(await notices(manager)).toMatchObject([{ kind: "TRACK_REQUESTED", name: h.name, track: 2 }]);
    for (const p of [boss, sup, other, admin, h]) expect(await notices(p)).toEqual([]);

    const say = { action: "opinion", studentId: h.studentId, text: " يستطيع " }, yes = { action: "approve", studentId: h.studentId, track: 2 };
    expect(await send(other, say)).toEqual([403, "notSupervisingThisHafiz"]);
    expect(await send(sup, say)).toEqual([200, null]);
    for (const body of [yes, { ...yes, action: "reject" }, { ...yes, action: "set" }]) {
      expect(await send(sup, body)).toEqual([403, "trackManagerOnly"]);
      for (const p of [admin, h]) expect((await send(p, body))[0]).toBe(403);
    }
    for (const p of [sup, admin, h]) expect((await listed(req(p))).status).toBe(403);
    expect(await list(manager)).toMatchObject([{ studentId: h.studentId, name: h.name, track: 1, requested: 2, opinion: "يستطيع" }]);

    expect(await send(manager, { ...yes, track: 3 })).toEqual([400, "noTrackChangeRequest"]); // غير ما رآه
    expect(await send(manager, yes)).toEqual([200, null]);
    expect(await profile(h.studentId)).toEqual({ track: 1, pendingTrack: 2, effectiveFrom: new Date(`${tomorrow()}T00:00:00.000Z`) });
    expect(await send(manager, yes)).toEqual([400, "noTrackChangeRequest"]);
    expect(await list(manager)).toEqual([]);
    expect(await notices(h)).toMatchObject([{ kind: "TRACK_APPROVED", name: null, track: 2, day: tomorrow() }]);
    expect(await notices(sup)).toMatchObject([{ kind: "TRACK_APPROVED", name: h.name }]);
    expect(await kinds(other)).toEqual([]);
  });

  it("الرفض بسببه يصل، ويبقى مساره، وله أن يطلب من جديد", async () => {
    const { manager, sup, h } = await scene();
    await ask(h, 3);
    expect(await send(manager, { action: "reject", studentId: h.studentId, track: 3, reason: "بعد شهر" })).toEqual([200, null]);
    expect(await profile(h.studentId)).toEqual({ track: 1, pendingTrack: null, effectiveFrom: null });
    for (const p of [h, sup]) expect(await notices(p)).toMatchObject([{ kind: "TRACK_REJECTED", track: 3, reason: "بعد شهر" }]);
    expect(await list(manager)).toEqual([]);
    await ask(h, 3);
    expect(await list(manager)).toHaveLength(1);
  });

  it("ما أُرسل قبل هذا التحديث، بلا صفّ طلب، يُبتّ فيه كغيره", async () => {
    const { manager, h } = await scene();
    await prisma.muddakirEvent.create({ data: { clientEventId: "old", studentId: h.studentId, dayDate: new Date("2026-12-01"), type: "TRACK_CHANGE_REQUEST", payload: { track: 2 }, occurredAt: new Date("2026-12-01T10:00:00Z") } });
    expect(await list(manager)).toHaveLength(1);
    expect(await send(manager, { action: "approve", studentId: h.studentId, track: 2 })).toEqual([200, null]);
    expect((await profile(h.studentId)).pendingTrack).toBe(2);
  });

  it("بلا مديرٍ للبرنامج يصل الإشعار إدارة المنصّة", async () => {
    const boss = await person([Role.CIRCLE_MANAGER]), h = await hafiz();
    await ask(h, 2);
    expect(await kinds(boss)).toEqual(["TRACK_REQUESTED"]);
  });
});

describe("التغيير المباشر والإشعار", () => {
  it("المدير يغيّر بلا طلب، وينتهي به المعلّق فلا يعود، ويرجع عنه قبل موعده", async () => {
    const { manager, sup, h } = await scene();
    await ask(h, 3);
    const set = (track: unknown) => send(manager, { action: "set", studentId: h.studentId, track });
    expect(await set(1)).toEqual([400, "trackSame"]);
    expect(await set(9)).toEqual([400, "trackNotAllowed"]);
    expect(await set(2)).toEqual([200, null]);
    expect((await profile(h.studentId)).pendingTrack).toBe(2);
    expect(await list(manager)).toEqual([]);
    for (const p of [h, sup]) expect(await notices(p)).toMatchObject([{ kind: "TRACK_CHANGED", track: 2, day: tomorrow() }]);
    expect(await set(1)).toEqual([200, null]);
    expect(await profile(h.studentId)).toEqual({ track: 1, pendingTrack: null, effectiveFrom: null });
    expect(await list(manager)).toEqual([]);
  });

  it("«علمت» لصاحب الإشعار وحده", async () => {
    const { manager, sup, h } = await scene();
    await ask(h, 2);
    const [n] = await notices(manager);
    await gotIt(req(sup, { id: n!.id }, "PATCH"));
    expect(await notices(manager)).toHaveLength(1);
    await gotIt(req(manager, { id: n!.id }, "PATCH"));
    expect(await notices(manager)).toEqual([]);
  });
});

describe("طلبات الإداريّ", () => {
  const decides = async (p: Person) => ((await (await inbox(req(p))).json()) as { canDecide: boolean }).canDecide;

  it("مدير مُدَّكِر وحده يعتمدها، وإدارة المنصّة تراها ولا تبتّ إلّا إن لم يكن مدير", async () => {
    const { boss, manager, admin, h } = await scene();
    const mode = () => createRequest({ actorUserId: admin.id, type: MuddakirRequestType.SET_MODE, payload: { studentId: h.studentId, mode: "REVIEW_ONLY" }, studentId: h.studentId });
    const a = await mode();
    expect([await decides(boss), await decides(manager), await decides(admin)]).toEqual([false, true, false]);
    await expect(decideRequest({ actorUserId: boss.id, requestId: a.id, decision: "APPROVED" })).rejects.toMatchObject({ key: "decideManagerOnly" });
    await decideRequest({ actorUserId: manager.id, requestId: a.id, decision: "APPROVED" }); // كان ينفَّذ لإدارة المنصّة وحدها
    expect((await prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId: h.studentId } })).mode).toBe("REVIEW_ONLY");
    const b = await mode();
    await prisma.muddakirStaff.updateMany({ where: { role: "MANAGER" }, data: { endedAt: new Date() } });
    expect(await decides(boss)).toBe(true);
    await decideRequest({ actorUserId: boss.id, requestId: b.id, decision: "APPROVED" });
  });

  it("الإلحاق المعتمَد يحمل مشرفه كما طُلب، ولا يُنشأ طلبٌ بتعيين مدير البرنامج", async () => {
    const { manager, sup, admin } = await scene(), { student } = await createStudent(prisma), target = await createUser(prisma, { roles: [] });
    const r = await createRequest({ actorUserId: admin.id, type: MuddakirRequestType.ENROLL, payload: { studentId: student.id, track: 2, supervisorId: sup.id }, studentId: student.id });
    await decideRequest({ actorUserId: manager.id, requestId: r.id, decision: "APPROVED" });
    expect((await profile(student.id)).track).toBe(2);
    expect(await prisma.muddakirSupervision.count({ where: { studentId: student.id, supervisorId: sup.id, endedAt: null } })).toBe(1);
    await expect(setMuddakirStaffRoles({ actorUserId: admin.id, targetUserId: target.id, desired: ["MANAGER"] })).rejects.toMatchObject({ key: "assignManagerPlatformOnly" });
  });
});
