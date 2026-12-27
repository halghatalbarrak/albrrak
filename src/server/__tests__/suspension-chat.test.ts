import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as absence, POST as decide } from "@/app/api/muddakir/quran-day/absence/route";
import { GET as read, POST as write } from "@/app/api/muddakir/quran-day/chat/route";
import { GET as mine, POST as writeMine } from "@/app/api/muddakir/quran-day/mine/route";
import { GET as todayScreen } from "@/app/api/muddakir/today/route";
import { navCounts } from "../nav-counts";
import { expelForever, expelPreview } from "../muddakir-expel";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { absenceView, type AbsenceView } from "../quran-day-absence";
import { adminChat, adminReply, hafizReply, keepSuspended, myChat, type SuspensionChat } from "../suspension-chat";
import { fakeAuthProvider, mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => {
  await resetDb();
  programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id;
});
afterAll(() => prisma.$disconnect());

type Person = { id: string; roles: Role[]; headers: HeadersInit };
const headersOf = async (authId: string) => ({ authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" });
async function person(roles: Role[] = [], staff?: MuddakirStaffRole): Promise<Person> {
  const authId = `chat-${++seq}`, user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, roles, headers: await headersOf(authId) };
}
/** حافظٌ موقوفٌ لغيابه. */
async function stopped() {
  const { user, student } = await createStudent(prisma), authId = `chat-${++seq}`;
  await prisma.user.update({ where: { id: user.id }, data: { authId } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId } });
  const day = await prisma.quranDay.create({ data: { openedBy: "x", closedAt: new Date() } });
  const { id } = await prisma.quranDaySuspension.create({ data: { studentId: student.id, dayId: day.id, suspendedBy: "x" } });
  return { id: user.id, roles: [Role.STUDENT], studentId: student.id, name: user.nameAsInId, stop: id, headers: await headersOf(authId) };
}
const req = (p: Person, body?: object, q = "") => new Request(`http://t/${q}`, { headers: p.headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
const result = async (r: Response) => [r.status, ((await r.json()) as { key?: string }).key ?? null];
const chatOf = async (p: Person, id?: string) => ((await (await read(req(p, undefined, id ? `?id=${id}` : ""))).json()) as { chat: SuspensionChat | null }).chat;
const say = (p: Person, text: unknown, id?: string) => write(req(p, { ...(id ? { id } : {}), text }));
const view = async (p: Person) => (await (await absence(req(p))).json()) as AbsenceView;
const texts = (c: SuspensionChat | null) => c!.lines.map((l) => [l.from, l.body]);

describe("محادثة الموقوف مع الإدارة", () => {
  it("عذره أوّل رسالة، ثمّ يتبادلان ما شاءا، وبقيّة المنصّة مغلقة", async () => {
    const boss = await person([Role.CIRCLE_MANAGER]), h = await stopped();
    expect((await say(h, "كنت مريضاً")).status).toBe(200);
    expect((await prisma.quranDaySuspension.findUniqueOrThrow({ where: { id: h.stop } })).excuse).toBe("كنت مريضاً");
    for (const [p, text, id] of [[boss, "سلامتك. متى تعافيت؟", h.stop], [h, "أمس", undefined], [h, "ومعي تقرير", undefined], [boss, "وصل", h.stop]] as const) expect((await say(p, text, id)).status).toBe(200);
    const all = [["HAFIZ", "كنت مريضاً"], ["ADMIN", "سلامتك. متى تعافيت؟"], ["HAFIZ", "أمس"], ["HAFIZ", "ومعي تقرير"], ["ADMIN", "وصل"]];
    expect(texts(await chatOf(h))).toEqual(all);
    const seen = await chatOf(boss, h.stop);
    expect(texts(seen)).toEqual(all);
    expect(seen).toMatchObject({ name: h.name, decision: null });
    expect(await result(await todayScreen(req(h)))).toEqual([403, "hafizSuspended"]);
  });

  it("العذر المكتوب قبل المحادثة يظهر أوّلها، واسم الإداريّ لا يظهر للحافظ", async () => {
    const boss = await person([Role.SUPER_ADMIN]), h = await stopped();
    await writeMine(req(h, { action: "excuse", text: "عذري" }));
    await say(boss, "شكراً", h.stop);
    const his = (await chatOf(h))!;
    expect(his.lines.map((l) => [l.kind, l.mine, l.by])).toEqual([["EXCUSE", true, null], ["MESSAGE", false, null]]);
    expect((await chatOf(boss, h.stop))!.lines[1]!.by).toEqual(expect.any(String));
  });

  it("لا يقرؤها ولا يكتب فيها غير إدارة المنصّة وصاحبها", async () => {
    const h = await stopped(), other = await stopped();
    await say(h, "عذرٌ سرّيّ");
    const guardian = await person([Role.GUARDIAN]);
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: h.studentId, status: "ACTIVE" } });
    const outsiders = [guardian, other, await person([], "MANAGER"), await person([], "ADMIN"), await person([], "SUPERVISOR"), await person([Role.TEACHER]), await person([Role.REGISTRAR]), await person([Role.TECH_ADMIN]), h];
    for (const p of outsiders) {
      expect((await read(req(p, undefined, `?id=${h.stop}`))).status).toBe(403);
      for (const body of [{ id: h.stop, text: "دخيل" }, { id: h.stop, action: "keep" }]) expect((await write(req(p, body))).status).toBe(403);
    }
    expect((await read(req(guardian))).status).toBe(403); // بلا معرّف: ليس له ملفّ حافظ
    expect(texts(await chatOf(other)).length).toBe(0);
    expect(await prisma.message.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
    const manager = outsiders[2]!, list = await view(manager);
    expect(JSON.stringify(list)).not.toContain("سرّيّ");
    expect(list.suspended.map((x) => [x.messages, x.fresh])).toEqual([[0, 0], [0, 0]]);
  });

  it("لا تُفتح بحسابٍ منتحَل، لا للحافظ ولا للإدارة", async () => {
    const h = await stopped();
    await say(h, "عذري");
    const asHafiz = { id: h.id, roles: h.roles, impersonating: true }, asBoss = { id: (await person([Role.SUPER_ADMIN])).id, roles: [Role.SUPER_ADMIN], impersonating: true };
    for (const run of [() => myChat(asHafiz), () => hafizReply(asHafiz, "x"), () => adminChat(asBoss, h.stop), () => adminReply(asBoss, h.stop, "x"), () => keepSuspended(asBoss, h.stop)]) await expect(run()).rejects.toMatchObject({ key: "chatOwnAccountOnly" });
  });

  it("عدد الجديد لكلّ إداريٍّ وحده، وفي التبويب، ويزول بفتحها", async () => {
    const a = await person([Role.SUPER_ADMIN]), b = await person([Role.CIRCLE_MANAGER]), h = await stopped();
    const tab = async (p: Person) => (await navCounts({ id: p.id, roles: p.roles }, "/admin/muddakir/absence", "muddakir"))["/admin/muddakir/absence"];
    await say(h, "عذري"); await say(h, "وأيضاً"); await say(h, "وأخيراً");
    expect((await view(a)).suspended[0]).toMatchObject({ messages: 3, fresh: 3 });
    expect(await tab(a)).toEqual({ pending: 3 }); // الموقوف ورسالتاه بعد العذر
    expect((await chatOf(a, h.stop))!.lines.every((l) => l.fresh)).toBe(true);
    expect((await view(a)).suspended[0]).toMatchObject({ messages: 3, fresh: 0 });
    expect(await tab(a)).toEqual({ pending: 1 });
    expect((await view(b)).suspended[0]).toMatchObject({ fresh: 3 });
    await say(a, "وصل", h.stop);
    expect((await view(b)).suspended[0]).toMatchObject({ messages: 4, fresh: 3 }); // ردّ زميله ليس رسالةً من الحافظ
    expect((await chatOf(h))!.lines.map((l) => l.fresh)).toEqual([false, false, false, true]);
    expect((await chatOf(h))!.lines.some((l) => l.fresh)).toBe(false);
  });

  it("التنبيه في أيّ صفحة: لكلّ طرفٍ ما كتبه الآخر وحده، ولا شيء لغيرهما", async () => {
    const boss = await person([Role.SUPER_ADMIN]), manager = await person([], "MANAGER"), h = await stopped(), other = await stopped();
    const alert = async (p: Person) => (await read(req(p, undefined, "?alert=1"))).json();
    await say(h, "عذري"); await say(h, "وأيضاً"); await say(boss, "وصل", h.stop);
    expect(await alert(boss)).toEqual({ admin: 2, mine: 0 });
    expect(await alert(h)).toEqual({ admin: 0, mine: 1 });
    expect(await alert(h)).toEqual({ admin: 0, mine: 1 }); // التنبيه لا يجعلها مقروءة
    for (const p of [other, manager]) expect(await alert(p)).toEqual({ admin: 0, mine: 0 });
    await chatOf(h); await chatOf(boss, h.stop);
    for (const p of [boss, h]) expect(await alert(p)).toEqual({ admin: 0, mine: 0 });
  });

  it("نصٌّ فارغ أو طويل يُرفض", async () => {
    const boss = await person([Role.SUPER_ADMIN]), h = await stopped();
    for (const text of ["", "  ", null, 5, "س".repeat(501)]) {
      expect(await result(await say(h, text))).toEqual([400, "chatTextRequired"]);
      expect(await result(await say(boss, text, h.stop))).toEqual([400, "chatTextRequired"]);
    }
    expect(await result(await say(boss, "نصّ", "لا-وجود-له"))).toEqual([400, "chatNotFound"]);
  });
});

describe("حال كلّ محادثة في صفحة «الاعتذار والإيقاف»", () => {
  const of = async (p: Person, stop: string) => (await view(p)).suspended.find((x) => x.id === stop)!;

  it("لم تُراسله ← عذره ينتظر الردّ ← رُدّ عليه ولم يقرأ ← قرأ ولم يردّ ← ردّ ثانيةً، والحال واحدةٌ عند المديرين", async () => {
    const a = await person([Role.SUPER_ADMIN]), b = await person([Role.CIRCLE_MANAGER]), h = await stopped();
    const nameA = (await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).nameAsInId;
    const both = async (state: string) => { for (const p of [a, b]) expect((await of(p, h.stop)).chat!.state).toBe(state); };
    await both("NEW");
    expect((await of(a, h.stop)).chat!.last).toBeNull();
    await say(h, "كنت مريضاً");
    await both("WAITING");
    expect((await of(a, h.stop)).chat!.last).toMatchObject({ kind: "EXCUSE", from: "HAFIZ", body: "كنت مريضاً", by: null });
    await chatOf(a, h.stop); // قراءة المدير ليست ردّاً
    await both("WAITING");
    await say(a, "سلامتك", h.stop);
    await both("UNREAD");
    expect((await of(a, h.stop)).chat!.last).toMatchObject({ from: "ADMIN", mine: true, body: "سلامتك" });
    expect((await of(b, h.stop)).chat!.last).toMatchObject({ from: "ADMIN", mine: false, by: nameA });
    await chatOf(b, h.stop); // قراءة مديرٍ آخر ليست قراءة الحافظ
    await both("UNREAD");
    await chatOf(h);
    await both("READ");
    await say(h, "شكراً");
    await both("WAITING");
    await write(req(b, { id: h.stop, action: "keep" }));
    await both("UNREAD");
    expect((await of(b, h.stop)).chat!.last).toMatchObject({ kind: "KEPT", mine: true, body: null });
  });

  it("الترتيب: من ينتظر الردّ، ثمّ من لم يُراسَل، ثمّ الباقون بالأحدث", async () => {
    const boss = await person([Role.SUPER_ADMIN]);
    const sent = await stopped(), read1 = await stopped(), fresh = await stopped(), early = await stopped(), late = await stopped();
    await say(boss, "أوّل", sent.stop); await say(boss, "ثانٍ", read1.stop); await chatOf(read1);
    await say(early, "عذر"); await say(late, "عذر");
    expect((await view(boss)).suspended.map((x) => [x.id, x.chat!.state])).toEqual([[late.stop, "WAITING"], [early.stop, "WAITING"], [fresh.stop, "NEW"], [read1.stop, "READ"], [sent.stop, "UNREAD"]]);
  });

  it("مدير البرنامج لا يرى حالها ولا نصّها، والحساب المنتحَل لا يرى النصّ", async () => {
    const boss = await person([Role.SUPER_ADMIN]), manager = await person([], "MANAGER"), h = await stopped();
    await say(h, "عذرٌ"); await say(boss, "ردٌّ سرّيّ", h.stop);
    const seen = await view(manager);
    expect(seen.suspended[0]!.chat).toBeNull();
    expect(JSON.stringify(seen)).not.toContain("سرّيّ");
    const as = await absenceView({ id: boss.id, roles: boss.roles, impersonating: true });
    expect(as.suspended[0]!.chat).toMatchObject({ state: "UNREAD", last: { body: null, by: null } });
  });
});

describe("القرار", () => {
  it("«إبقاؤه موقوفاً» يظهر للطرفين، ويبقى موقوفاً والمحادثة مفتوحة", async () => {
    const boss = await person([Role.SUPER_ADMIN]), h = await stopped();
    await say(h, "عذري");
    expect((await write(req(boss, { id: h.stop, action: "keep" }))).status).toBe(200);
    expect((await chatOf(h))!.lines.map((l) => [l.kind, l.from, l.body, l.fresh])).toEqual([["EXCUSE", "HAFIZ", "عذري", false], ["KEPT", "ADMIN", null, true]]);
    expect(await result(await todayScreen(req(h)))).toEqual([403, "hafizSuspended"]);
    expect((await say(h, "أرجو النظر ثانيةً")).status).toBe(200);
  });

  it("بعد «إعادته» تبقى للقراءة عند الطرفين ولا يُكتب فيها، ومن لا موعد له أوّلاً", async () => {
    const boss = await person([Role.SUPER_ADMIN]), h = await stopped(), dated = await stopped();
    await say(h, "عذري"); await say(boss, "نعيدك", h.stop);
    await prisma.quranDaySuspension.update({ where: { id: dated.stop }, data: { decision: "RESTORED", decidedBy: boss.id, decidedAt: new Date(), makeupDate: new Date("2099-01-01") } });
    expect((await decide(req(boss, { action: "restore", id: h.stop }))).status).toBe(200);
    for (const r of [await say(h, "بعد"), await say(boss, "بعد", h.stop)]) expect(await result(r)).toEqual([400, "chatClosed"]);
    expect(await result(await write(req(boss, { id: h.stop, action: "keep" })))).toEqual([400, "quranDayDecided"]);
    for (const c of [await chatOf(h), await chatOf(boss, h.stop)]) { expect(c!.decision).toBe("RESTORED"); expect(c!.lines).toHaveLength(2); }
    expect(await (await mine(req(h))).json()).toMatchObject({ suspension: null, pastChat: true });
    expect(await (await mine(req(dated))).json()).toMatchObject({ pastChat: false });
    expect(await chatOf(dated)).toBeNull();
    const v = await view(boss);
    expect(v.owed.map((x) => x.id)).toEqual([h.stop, dated.stop]);
    expect(v.decided.find((x) => x.id === h.stop)).toMatchObject({ chat: true });
  });

  it.each([[true, [Role.STUDENT]], [false, [Role.STUDENT, Role.TEACHER]]])("الفصل النهائيّ يحذفها كاملةً، ولا يمسّ محادثة غيره (يُحذف حسابه: %s)", async (wipes, roles) => {
    const boss = await person([Role.SUPER_ADMIN]), h = await stopped(), other = await stopped();
    await prisma.user.update({ where: { id: h.id }, data: { roles } });
    for (const x of [h, other]) { await say(x, "عذر"); await say(x, "رسالته"); await say(boss, "ردّ", x.stop); await keepSuspended({ ...boss, impersonating: false }, x.stop); await chatOf(boss, x.stop); await chatOf(x); }
    const state = async (id: string) => {
      const messages = await prisma.message.findMany({ where: { conversationId: id } });
      return [await prisma.conversation.count({ where: { id } }), messages.length, await prisma.auditLog.count({ where: { entityId: id } }), await prisma.quranDaySuspension.count({ where: { id } })];
    };
    const reads = await prisma.messageRead.count();
    expect((await expelPreview(boss, h.studentId)).keep.length === 0).toBe(wipes);
    await expelForever(boss, { studentId: h.studentId, typedName: h.name, wipesAccount: wipes }, prisma, fakeAuthProvider);
    expect(await state(h.stop)).toEqual([0, 0, 0, 0]);
    expect(await state(other.stop)).toEqual([1, 2, 1, 1]);
    expect(await prisma.messageRead.count()).toBe(reads / 2);
  });
});
