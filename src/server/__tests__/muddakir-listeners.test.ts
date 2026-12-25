import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as myScreen } from "@/app/api/listener/route";
import { GET as inviteStatus, POST as joinRoute } from "@/app/api/listener/join/route";
import { GET as adminGet, POST as adminPost } from "@/app/api/muddakir/listeners/route";
import { GET as overview } from "@/app/api/muddakir/overview/route";
import { GET as studentJourney } from "@/app/api/students/[id]/journey/route";
import { getMyPage } from "../me";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { assignToListener, createListenerInvite, getListenersAdmin, INVITE_DAYS, listenerView, registerListener, setListenerStopped, stopListenerInvite } from "../muddakir-listeners";
import { fakeAuthProvider, mintJwt } from "../testing/auth";
import { createStudent, createUser, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

const muddakir = () => prisma.program.upsert({ where: { key: ProgramKey.MUDDAKIR }, update: {}, create: { key: ProgramKey.MUDDAKIR, nameAr: "المُدَّكِر" } });
beforeEach(async () => { await resetDb(); await muddakir(); });
afterAll(() => prisma.$disconnect());

let seq = 0;
async function person(roles: Role[] = [], staff?: MuddakirStaffRole, data: { phone?: string; email?: string } = {}) {
  const authId = `quran-day-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  if (Object.keys(data).length) await prisma.user.update({ where: { id: user.id }, data });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, headers: { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" } };
}
async function hafiz(pages: number[] = []) {
  const program = await muddakir();
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId: program.id } });
  await prisma.muddakirFace.createMany({ data: pages.map((page) => ({ studentId: student.id, page, state: "IN_REVIEW" as const })) });
  return { id: student.id, userId: user.id, name: user.nameAsInId };
}
const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;
const get = (h: HeadersInit = {}, q = "") => new Request(`http://t/${q}`, { headers: h });
const post = (body: object, h: HeadersInit = {}) => new Request("http://t/", { method: "POST", headers: h, body: JSON.stringify(body) });
const form = (token: string, phone = "0500000301") => ({ token, name: "مسمّع تجريبي", phone, password: "12345678" });
const register = (token: string, phone?: string, provider = fakeAuthProvider, now?: Date) => registerListener(form(token, phone), prisma, provider, now);
const key = (k: string) => expect.objectContaining({ key: k });

describe("رابط التسجيل", () => {
  it("يصلح لعدّة مسمّعين، وكلٌّ منهم يظهر في القائمة وحسابه بلا دورٍ آخر", async () => {
    const m = await person([], "MANAGER");
    const token = tokenOf((await createListenerInvite(m.id)).url);
    const a = await register(token), b = await register(token, "+966500000302");
    const admin = await getListenersAdmin();
    expect(new Set(admin.listeners.map((l) => l.userId))).toEqual(new Set([a.userId, b.userId]));
    expect(await prisma.user.findUniqueOrThrow({ where: { id: a.userId } })).toMatchObject({ roles: [], phone: "+966500000301", email: "u966500000301@albrrak.app" });
    expect(await getMyPage(a.userId)).toMatchObject({ isListener: true, muddakirStaff: [], roles: [] });
  });

  it("المنتهي والموقوف والمجهول مرفوضون، ولا يُنشأ حساب", async () => {
    const m = await person([], "MANAGER");
    const first = await createListenerInvite(m.id), second = await createListenerInvite(m.id);
    const at = (days: number) => new Date(Date.now() + days * 86_400_000);
    const users = await prisma.user.count();
    await expect(register(tokenOf(first.url), undefined, fakeAuthProvider, at(INVITE_DAYS + 0.01))).rejects.toEqual(key("listenerInviteInvalid"));
    await stopListenerInvite(m.id, second.id);
    await expect(register(tokenOf(second.url))).rejects.toEqual(key("listenerInviteInvalid"));
    await expect(register("x")).rejects.toEqual(key("listenerInviteInvalid"));
    // وبالمسار: للزائر ولصاحب الحساب
    await prisma.muddakirListenerInvite.update({ where: { id: first.id }, data: { expiresAt: at(-1) } });
    expect((await inviteStatus(get({}, `?token=${tokenOf(first.url)}`))).status).toBe(400);
    const g = await person([Role.GUARDIAN]);
    for (const t of [first, second]) expect((await joinRoute(post({ token: tokenOf(t.url) }, g.headers))).status).toBe(400);
    expect([await prisma.muddakirListener.count(), await prisma.user.count()]).toEqual([0, users + 1]);
    expect((await getListenersAdmin()).invites).toEqual([]);
  });

  it("الاسم والرقم وكلمة المرور تُفحص", async () => {
    const token = tokenOf((await createListenerInvite((await person([], "MANAGER")).id)).url);
    await expect(registerListener({ ...form(token), password: "1234567" }, prisma, fakeAuthProvider)).rejects.toEqual(key("passwordMinEight"));
    await expect(registerListener({ ...form(token), name: " " }, prisma, fakeAuthProvider)).rejects.toEqual(key("nameRequired"));
    for (const phone of ["", "123", "050000030", "96650000030"]) await expect(register(token, phone)).rejects.toEqual(key("listenerPhoneInvalid"));
  });
});

describe("رقمٌ له حساب", () => {
  it("لا حسابَ ثانٍ ولا تغيير لكلمة المرور؛ ثمّ يدخل بحسابه فيُضاف له الدور وتبقى أدواره", async () => {
    const token = tokenOf((await createListenerInvite((await person([], "MANAGER")).id)).url);
    const g = await person([Role.GUARDIAN], undefined, { phone: "0500000303" }); // مخزَّنٌ بصيغةٍ أخرى
    const provider = { ...fakeAuthProvider, createAuthUser: vi.fn(fakeAuthProvider.createAuthUser), setPassword: vi.fn(fakeAuthProvider.setPassword) };
    await expect(register(token, "+966500000303", provider)).rejects.toEqual(key("listenerPhoneHasAccount"));
    expect([provider.createAuthUser, provider.setPassword].map((f) => f.mock.calls.length)).toEqual([0, 0]);

    expect((await myScreen(get(g.headers))).status).toBe(403);
    expect((await joinRoute(post({ token }, g.headers))).status).toBe(201);
    expect((await joinRoute(post({ token }, g.headers))).status).toBe(201); // الإعادة لا تكرّر
    expect(await prisma.muddakirListener.count()).toBe(1);
    expect(await getMyPage(g.id)).toMatchObject({ roles: ["GUARDIAN"], isListener: true });
    expect((await myScreen(get(g.headers))).status).toBe(200);
  });

  it("بريدٌ محجوزٌ في خدمة الدخول وحدها ⟵ حسابٌ قائم لا تُضبط كلمة مروره", async () => {
    const token = tokenOf((await createListenerInvite((await person([], "MANAGER")).id)).url);
    const setPassword = vi.fn(async () => undefined), deleteAuthUser = vi.fn(async () => undefined);
    const provider = { ...fakeAuthProvider, setPassword, deleteAuthUser, createAuthUser: async () => { throw Object.assign(new Error("exists"), { status: 422 }); } };
    await expect(register(token, undefined, provider)).rejects.toEqual(key("listenerPhoneHasAccount"));
    expect([setPassword.mock.calls.length, deleteAuthUser.mock.calls.length]).toEqual([0, 0]);
  });
});

describe("الصلاحيّات", () => {
  it("القسم لمدير البرنامج وإدارة المنصّة وحدهم", async () => {
    const status = async (p: { headers: HeadersInit }) => [(await adminGet(get(p.headers))).status, (await adminPost(post({ action: "invite" }, p.headers))).status];
    await hafiz();
    for (const p of [await person([], "MANAGER"), await person([Role.SUPER_ADMIN]), await person([Role.CIRCLE_MANAGER])]) expect(await status(p)).toEqual([200, 201]);
    const listener = await person();
    await prisma.muddakirListener.create({ data: { userId: listener.id, inviteId: "i" } });
    for (const p of [listener, await person([], "ADMIN"), await person([], "SUPERVISOR"), await person([], "EXAMINER"), await person([Role.TEACHER]), await person([Role.GUARDIAN])]) expect(await status(p)).toEqual([403, 403]);
    expect((await adminGet(get())).status).toBe(401);
  });

  it("المسمّع يرى المسندين إليه وحدهم: الاسم والمحفوظ لا غير، ولا يفتح ما سواه", async () => {
    await seedMushafFaces(prisma);
    const m = await person([], "MANAGER"), l = await person(), other = await person();
    await prisma.muddakirListener.createMany({ data: [l, other].map((x) => ({ userId: x.id, inviteId: "i" })) });
    const mine = await hafiz([1, 2, 3, 10]), his = await hafiz([5]);
    await prisma.user.update({ where: { id: mine.userId }, data: { phone: "+966500000399" } });
    await assignToListener(m.id, l.id, [mine.id]);
    await assignToListener(m.id, other.id, [his.id]);
    const { hafiz: rows } = (await (await myScreen(get(l.headers))).json()) as { hafiz: object[] };
    expect(rows).toEqual([{ id: mine.id, name: mine.name, pages: 4, memorized: [expect.objectContaining({ from: 1, to: 3, fromSurah: 1 }), expect.objectContaining({ from: 10, to: 10 })] }]);
    expect(Object.keys(rows[0]!).sort()).toEqual(["id", "memorized", "name", "pages"]);
    expect((await overview(get(l.headers))).status).toBe(403);
    expect((await studentJourney(get(l.headers), { params: Promise.resolve({ id: mine.id }) })).status).toBe(403);
  });

  it("الموقوف يُمنع في الحال، ولا يعود برابطٍ بل بيد المدير فيجد إسناده", async () => {
    const m = await person([], "MANAGER"), l = await person(), h = await hafiz();
    const token = tokenOf((await createListenerInvite(m.id)).url);
    expect((await joinRoute(post({ token }, l.headers))).status).toBe(201);
    await assignToListener(m.id, l.id, [h.id]);
    await setListenerStopped(m.id, l.id, true);
    expect((await myScreen(get(l.headers))).status).toBe(403);
    expect((await joinRoute(post({ token }, l.headers))).status).toBe(403);
    expect((await getMyPage(l.id)).isListener).toBe(false);
    await expect(assignToListener(m.id, l.id, [])).rejects.toEqual(key("listenerIsStopped"));
    await setListenerStopped(m.id, l.id, false);
    expect((await listenerView(l.id)).hafiz).toHaveLength(1);
  });
});

describe("الإسناد", () => {
  it("القائمة تُضبط كما اختيرت، والحافظ عند مسمّعٍ واحد فينتقل، ولا يُحذف سجلّ", async () => {
    const m = await person([], "MANAGER"), a = await person(), b = await person();
    await prisma.muddakirListener.createMany({ data: [a, b].map((x) => ({ userId: x.id, inviteId: "i" })) });
    const [x, y, z] = [await hafiz(), await hafiz(), await hafiz()];
    const of = async (id: string) => (await getListenersAdmin()).listeners.find((l) => l.userId === id)!.studentIds.sort();
    await assignToListener(m.id, a.id, [x.id, y.id]);
    await assignToListener(m.id, b.id, [y.id, z.id]);
    expect([await of(a.id), await of(b.id)]).toEqual([[x.id], [y.id, z.id].sort()]);
    await assignToListener(m.id, b.id, [z.id]);
    expect(await of(b.id)).toEqual([z.id]);
    expect(await prisma.muddakirListening.count()).toBe(4); // x · y · y · z
    // من غادر البرنامج لا يراه مسمّعه
    await prisma.enrollment.updateMany({ where: { studentId: z.id }, data: { endedAt: new Date() } });
    expect((await listenerView(b.id)).hafiz).toEqual([]);
  });

  it("لا يُسند غير حافظ، ولا المسمّع إلى نفسه", async () => {
    const m = await person([], "MANAGER"), h = await hafiz(), { student } = await createStudent(prisma);
    await prisma.muddakirListener.create({ data: { userId: h.userId, inviteId: "i" } });
    await expect(assignToListener(m.id, h.userId, [student.id])).rejects.toEqual(key("hafizNotEnrolledInMuddakir"));
    await expect(assignToListener(m.id, h.userId, [h.id])).rejects.toEqual(key("listenerSelfAssign"));
    await expect(assignToListener(m.id, "none", [h.id])).rejects.toEqual(key("listenerNotFound"));
  });
});
