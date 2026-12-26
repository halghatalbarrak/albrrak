import { MuddakirStaffRole, PointGrantSource, Prisma, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as preview, POST as expel } from "@/app/api/muddakir/expel/route";
import { DELETED_PERSON } from "@/lib/deleted-person";
import { expelStudent } from "../enrollment";
import { expelForever, expelPreview } from "../muddakir-expel";
import { assignToListener } from "../muddakir-listeners";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { getHafizReport } from "../muddakir-report";
import { MUDDAKIR_ITEM_IDS } from "../points-ledger";
import { openQuranDay, closeQuranDay } from "../quran-day";
import { quranDayRecords } from "../quran-day-record";
import { fakeAuthProvider, mintJwt } from "../testing/auth";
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
const today = () => new Date(new Date().toISOString().slice(0, 10));
async function person(roles: Role[] = [], staff?: MuddakirStaffRole) {
  const authId = `expel-${++seq}`, user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, roles, headers: { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" } };
}
const read = (p: { headers: HeadersInit }, id: string) => preview(new Request(`http://t/?hafiz=${id}`, { headers: p.headers }));
const write = (p: { headers: HeadersInit }, body: object) => expel(new Request("http://t/", { method: "POST", headers: p.headers, body: JSON.stringify(body) }));
const keyOf = async (r: Response) => [r.status, ((await r.json()) as { key?: string }).key ?? null];

/** حافظٌ له سجلٌّ في كلّ بابٍ من أبواب البرنامج والحساب. */
async function hafiz(l: { id: string }, boss: { id: string }) {
  const { user, student } = await createStudent(prisma);
  const studentId = student.id, mine = { studentId }, n = ++seq;
  await prisma.user.update({ where: { id: user.id }, data: { authId: `hafiz-${n}`, nameAsInId: `الحافظ التجريبي رقم ${n}` } });
  await ensureMuddakirProfile(prisma, studentId);
  await prisma.enrollment.create({ data: { ...mine, programId, startedAt: new Date(Date.now() - 20 * DAY) } });
  await prisma.muddakirFace.createMany({ data: Array.from({ length: 11 }, (_, i) => ({ ...mine, page: i + 1, state: "IN_REVIEW" as const })) });
  await prisma.muddakirDay.create({ data: { ...mine, dayDate: today() } });
  const error = await prisma.muddakirError.create({ data: { ...mine, page: 2, lineNo: 1, source: "SUPERVISOR", openedOn: today() } });
  const mark = { ...mine, surah: 2, page: 2, date: today(), recordedBy: l.id };
  await prisma.mushafMark.createMany({ data: [{ ...mark, kind: "ERROR", source: "MUDDAKIR", refId: error.id, ayah: 1 }, { ...mark, kind: "ERROR", source: "QURAN_DAY", refId: "x", ayah: 2 }] });
  await prisma.mushafReview.create({ data: { ...mine, surah: 2, ayah: 1, reviewedBy: user.id } });
  const cert = await prisma.certificate.create({ data: { ...mine, template: "MUDDAKIR_STAGE", verifyToken: `v-${n}` } });
  await prisma.muddakirRecitation.create({ data: { ...mine, stage: 1, passed: true, examinerId: l.id, recitedOn: today(), certificateId: cert.id } });
  await prisma.muddakirSupervision.create({ data: { ...mine, supervisorId: l.id } });
  await prisma.muddakirAdminRequest.create({ data: { ...mine, type: "SET_START_POSITION", payload: { studentId }, requestedBy: l.id } });
  // نقاط البرنامج ونقاطٌ من بابٍ آخر
  const item = (id: string) => prisma.pointItem.upsert({ where: { id }, update: {}, create: { id, nameAr: id, value: 1, grantSource: PointGrantSource.AUTO } });
  await item(MUDDAKIR_ITEM_IDS[0]!); await item("gift");
  const tx = await prisma.pointTransaction.create({ data: { ...mine, pointItemId: MUDDAKIR_ITEM_IDS[0]!, amount: 100, grantSource: PointGrantSource.AUTO } });
  await prisma.pointTransaction.create({ data: { ...mine, pointItemId: "gift", amount: 30, grantSource: PointGrantSource.ADMIN } });
  await prisma.pointEntry.create({ data: { ...mine, rule: "WARD", ref: "r", day: today(), code: "WARD", amount: 100, facts: {}, transactionId: tx.id } });
  await prisma.event.createMany({ data: [{ type: "MUDDAKIR_DAY_DONE", subjectType: "Student", subjectId: studentId, actorId: user.id, payload: {} }, { type: "X", subjectType: "MuddakirError", subjectId: error.id, actorId: l.id, payload: {} }] });
  await prisma.auditLog.create({ data: { action: "X", entity: "MuddakirProfile", entityId: studentId, actorId: boss.id, label: "س" } });
  // الحساب
  const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
  await prisma.guardianLink.create({ data: { ...mine, guardianId: guardian.id, status: "ACTIVE" } });
  const device = await prisma.kidDevice.create({ data: { tokenHash: `t-${n}`, kind: "PHONE", label: "جهاز", activeStudentId: studentId } });
  await prisma.kidDeviceChild.create({ data: { ...mine, deviceId: device.id, guardianId: guardian.id } });
  await prisma.kidCode.create({ data: { subjectId: studentId, hash: "h" } });
  const fruit = await prisma.marketItem.create({ data: { nameAr: "ثمرة تجريبية", pricePoints: 5, stock: 4 } });
  await prisma.purchase.create({ data: { ...mine, marketItemId: fruit.id, pricePaid: 5, sellerUserId: boss.id } });
  await prisma.purchase.create({ data: { ...mine, marketItemId: fruit.id, pricePaid: 5, sellerUserId: boss.id, deliveredAt: new Date() } });
  // محادثةٌ فيها رسالةٌ لغيره، وأخرى ليس فيها إلّا رسالته
  const talk = async (theirs: boolean) => {
    const conversationId = (await prisma.conversation.create({ data: {} })).id;
    await prisma.conversationMember.createMany({ data: [{ conversationId, userId: user.id }, { conversationId, userId: l.id }] });
    await prisma.message.create({ data: { conversationId, senderId: user.id, body: "منه" } });
    if (theirs) await prisma.message.create({ data: { conversationId, senderId: l.id, body: "إليه" } });
    return conversationId;
  };
  return { studentId, userId: user.id, name: `الحافظ التجريبي رقم ${n}`, guardianId: guardian.id, deviceId: device.id, fruitId: fruit.id, kept: await talk(true), empty: await talk(false) };
}
type Hafiz = Awaited<ReturnType<typeof hafiz>>;

const scene = async () => {
  const boss = await person([Role.SUPER_ADMIN]), l = await person();
  await prisma.muddakirListener.create({ data: { userId: l.id, inviteId: "i" } });
  return { boss, l, h: await hafiz(l, boss), other: await hafiz(l, boss) };
};
/** كلّ صفٍّ في القاعدة، باسم جدوله. */
async function everything(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const { name } of Prisma.dmmf.datamodel.models)
    out[name] = (await (prisma as unknown as Record<string, { findMany(): Promise<object[]> }>)[name[0]!.toLowerCase() + name.slice(1)]!.findMany()).map((r) => JSON.stringify(r, (_, v) => (typeof v === "bigint" ? String(v) : v)));
  return out;
}
const having = (all: Record<string, string[]>, ...needles: string[]) => Object.entries(all).flatMap(([m, rows]) => rows.filter((r) => needles.some((n) => r.includes(n))).map((r) => `${m} ${r}`)).sort();
const go = (boss: { id: string; roles: Role[] }, h: Hafiz, wipesAccount = true, provider = fakeAuthProvider) => expelForever(boss, { studentId: h.studentId, typedName: h.name, wipesAccount }, prisma, provider);
const sum = async (studentId: string) => (await prisma.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } }))._sum.amount;

describe("الفصل النهائيّ من مُدَّكِر", () => {
  it("لا يبقى له أثر، ولا يتغيّر سجلٌّ لغيره، والأعداد المعروضة هي المحذوفة", async () => {
    const { boss, h, other } = await scene();
    const before = await everything(), mine = [h.studentId, h.userId, h.name];
    const shown = await expelPreview(boss, h.studentId);
    expect(shown).toMatchObject({ name: h.name, keep: [], paused: false, undelivered: 1, listeningTo: 0 });
    expect(await everything()).toEqual(before); // العرض لا يغيّر شيئاً

    const signedOut: string[] = [];
    expect(await go(boss, h, true, { ...fakeAuthProvider, deleteAuthUser: async ({ authId }) => { signedOut.push(authId); } })).toEqual({ accountDeleted: true });
    expect(signedOut).toHaveLength(1);
    const after = await everything();
    expect(having(after, ...mine)).toEqual([]);
    expect(having(after, other.studentId, other.userId)).toEqual(having(before, other.studentId, other.userId));

    // ما نقص من القاعدة كلّها = مجموع ما عُرض، وما زاد سطر السجلّ وحده
    const size = (all: Record<string, string[]>) => Object.values(all).reduce((a, r) => a + r.length, 0);
    const promised = [...shown.program, ...shown.account].reduce((a, g) => a + g.count, 0);
    expect(size(before) - size(after)).toBe(promised + 1 - 1); // رمز دخوله من الجهاز، وسطر السجلّ
    expect(await prisma.user.count({ where: { id: h.guardianId } })).toBe(1);
  });

  it("السجلّ: «حُذف حافظ» ومن حذفه ومتى، بلا اسمه ولا معرّفه", async () => {
    const { boss, h } = await scene();
    await go(boss, h);
    const rows = await prisma.auditLog.findMany({ where: { label: "حُذف حافظ" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: boss.id, entityId: "-" });
    expect(Date.now() - rows[0]!.at.getTime()).toBeLessThan(60_000);
  });

  it("ثمرته التي لم يستلمها ترجع إلى المخزون، والمستلَمة لا؛ والمحادثة يبقى فيها كلام غيره وحده؛ وجهازه يُفصل", async () => {
    const { boss, h, other } = await scene();
    await go(boss, h);
    expect((await prisma.marketItem.findUniqueOrThrow({ where: { id: h.fruitId } })).stock).toBe(5);
    expect((await prisma.marketItem.findUniqueOrThrow({ where: { id: other.fruitId } })).stock).toBe(4);
    expect((await prisma.message.findMany({ where: { conversationId: h.kept } })).map((m) => m.body)).toEqual(["إليه"]);
    expect(await prisma.conversation.count({ where: { id: h.empty } })).toBe(0);
    expect(await prisma.kidDevice.findUniqueOrThrow({ where: { id: h.deviceId } })).toMatchObject({ activeStudentId: null, endedAt: expect.any(Date) });
  });

  it("من سمّع لهم وأشرف عليهم تبقى سجلّاتهم، ومكان اسمه «محذوف»، وينتهي إسنادهم إليه", async () => {
    const { boss, h, other } = await scene();
    await prisma.muddakirListener.create({ data: { userId: h.userId, inviteId: "i" } });
    await assignToListener(boss.id, h.userId, [other.studentId]);
    await prisma.muddakirSupervision.create({ data: { studentId: other.studentId, supervisorId: h.userId, endedAt: new Date() } });
    const day = await prisma.quranDay.create({ data: { openedBy: boss.id, openedAt: new Date(Date.now() - 2 * DAY), closedAt: new Date(Date.now() - DAY) } });
    const heard = { dayId: day.id, studentId: other.studentId, listenerUserId: h.userId, hizb: 1, type: "DONE", occurredAt: new Date() };
    await prisma.quranDayEvent.create({ data: { ...heard, id: "11111111-1111-4111-8111-111111111111" } });
    expect((await expelPreview(boss, h.studentId)).listeningTo).toBe(1);

    await go(boss, h);
    expect(await prisma.quranDayEvent.count({ where: { studentId: other.studentId } })).toBe(1);
    expect((await quranDayRecords([other.studentId], true)).get(other.studentId)!.days[0]!.hizbs[0]!.listeners).toEqual([DELETED_PERSON]);
    expect((await getHafizReport(other.studentId)).supervisors.map((s) => s.name)).toContain(DELETED_PERSON);
    expect(await prisma.muddakirListening.findMany({ where: { studentId: other.studentId } })).toMatchObject([{ endedAt: expect.any(Date) }]);
  });

  it("إن تعذّر حذف الدخول رجع كلّ شيء؛ وإن كان محذوفاً من قبلُ تمّ", async () => {
    const { boss, h } = await scene();
    const before = await everything();
    const failing = (status: number) => ({ ...fakeAuthProvider, deleteAuthUser: async () => { throw Object.assign(new Error("تجريبيّ"), { status }); } });
    await expect(go(boss, h, true, failing(500))).rejects.toThrow("تجريبيّ");
    expect(await everything()).toEqual(before);
    expect(await go(boss, h, true, failing(404))).toEqual({ accountDeleted: true });
  });
});

describe("يبقى حسابه", () => {
  const cases: [string, string, (h: Hafiz) => Promise<unknown>][] = [
    ["له دورٌ في المنصّة", "ROLE", (h) => prisma.user.update({ where: { id: h.userId }, data: { roles: [Role.STUDENT, Role.TEACHER] } })],
    ["له دورٌ في مُدَّكِر", "ROLE", (h) => prisma.muddakirStaff.create({ data: { userId: h.userId, role: "SUPERVISOR", assignedBy: h.userId } })],
    ["كان في برنامجٍ آخر", "PROGRAM", async (h) => prisma.enrollment.create({ data: { studentId: h.studentId, programId: (await createProgram(prisma, ProgramKey.MARAQI)).id, startedAt: new Date(Date.now() - 90 * DAY), endedAt: new Date(Date.now() - 60 * DAY) } })],
    ["له أبناء", "CHILDREN", async (h) => prisma.guardianLink.create({ data: { guardianId: h.userId, studentId: (await createStudent(prisma)).student.id, status: "ACTIVE" } })],
  ];
  it.each(cases)("%s: يُحذف سجلّ مُدَّكِر وحده", async (_, reason, make) => {
    const { boss, h, other } = await scene();
    await make(h);
    const before = await everything();
    expect(await expelPreview(boss, h.studentId)).toMatchObject({ keep: [reason], account: [], undelivered: 0 });
    const never = { ...fakeAuthProvider, deleteAuthUser: async () => { throw new Error("لا يُحذف دخوله"); } };
    expect(await go(boss, h, false, never)).toEqual({ accountDeleted: false });

    const after = await everything();
    expect(having(after, other.studentId, other.userId)).toEqual(having(before, other.studentId, other.userId));
    for (const m of ["User", "GuardianLink", "Purchase", "KidDeviceChild", "Conversation", "Message", "MarketItem", "MuddakirStaff"]) expect([m, after[m]]).toEqual([m, before[m]]);
    const left = having(after, h.studentId).map((r) => r.split(" ")[0]!);
    expect(left.filter((m) => /^(Muddakir|QuranDay|Mushaf|Certificate|PointEntry|Event|AuditLog)/.test(m))).toEqual([]);
    expect(await prisma.enrollment.count({ where: { studentId: h.studentId, programId } })).toBe(0);
    expect((await prisma.student.findUniqueOrThrow({ where: { id: h.studentId } })).state).toBe("WITHDRAWN");
    expect(await sum(h.studentId)).toBe(30); // نقاط البرنامج وحدها ذهبت
  });

  it("من صرف نقاط البرنامج لا ينزل رصيده عن الصفر، وعلامة برنامجٍ آخر ومراجعتها باقيتان", async () => {
    const { boss, h } = await scene();
    await prisma.user.update({ where: { id: h.userId }, data: { roles: [Role.STUDENT, Role.TEACHER] } });
    await prisma.pointTransaction.create({ data: { studentId: h.studentId, pointItemId: "gift", amount: -90, grantSource: PointGrantSource.ADMIN } });
    await prisma.mushafMark.create({ data: { studentId: h.studentId, kind: "ERROR", source: "HASAD", surah: 3, ayah: 1, page: 50, date: today(), recordedBy: boss.id } });
    await prisma.mushafReview.create({ data: { studentId: h.studentId, surah: 3, ayah: 1, reviewedBy: h.userId } });
    await go(boss, h, false);
    expect(await sum(h.studentId)).toBe(0);
    expect(await prisma.mushafMark.findMany({ where: { studentId: h.studentId } })).toMatchObject([{ source: "HASAD" }]);
    expect(await prisma.mushafReview.findMany({ where: { studentId: h.studentId } })).toMatchObject([{ surah: 3 }]);
  });
});

describe("من يفصل، ومتى يُرفض", () => {
  it("لإدارة المنصّة وحدها: غيرها 403 في العرض والحذف", async () => {
    const { l, h } = await scene();
    const others = [l, await person([], "MANAGER"), await person([], "ADMIN"), await person([], "SUPERVISOR"), await person([Role.TEACHER]), await person([Role.REGISTRAR])];
    for (const p of others) {
      expect((await read(p, h.studentId)).status).toBe(403);
      expect((await write(p, { studentId: h.studentId, name: h.name, account: true })).status).toBe(403);
    }
    expect(await prisma.student.count({ where: { id: h.studentId } })).toBe(1);
    expect((await read(await person([Role.CIRCLE_MANAGER]), h.studentId)).status).toBe(200);
  });

  it("اسمٌ ناقص، أو حالٌ تغيّرت، أو غير ملتحق، أو مفصولٌ من قبل: لا يُحذف شيء", async () => {
    const { boss, h, other } = await scene();
    const before = await everything();
    for (const name of ["", "الحافظ التجريبي", other.name, null]) expect(await keyOf(await write(boss, { studentId: h.studentId, name, account: true }))).toEqual([400, "expelNameMismatch"]);
    expect(await keyOf(await write(boss, { studentId: h.studentId, name: h.name, account: false }))).toEqual([400, "expelChanged"]);
    expect(await keyOf(await write(boss, { studentId: "x", name: "x", account: true }))).toEqual([400, "hafizNotEnrolledInMuddakir"]);
    await expect(expelStudent(boss.id, h.studentId, "سبب")).rejects.toMatchObject({ key: "expelMuddakirPage" });
    expect(await everything()).toEqual(before);
    await prisma.enrollment.updateMany({ where: { studentId: h.studentId }, data: { endedAt: new Date() } });
    expect(await keyOf(await read(boss, h.studentId))).toEqual([400, "hafizNotEnrolledInMuddakir"]);
  });

  it("المعلّق يُفصل، ومن سُمّع له في يومٍ قرآنيٍّ مفتوح ينتظر إغلاقه", async () => {
    const { boss, l, h } = await scene();
    await assignToListener(boss.id, l.id, [h.studentId]);
    const dayId = await openQuranDay(boss.id);
    await prisma.quranDayEvent.create({ data: { dayId, studentId: h.studentId, listenerUserId: l.id, hizb: 1, type: "DONE", occurredAt: new Date(), id: "22222222-2222-4222-8222-222222222222" } });
    await expect(go(boss, h)).rejects.toMatchObject({ key: "expelQuranDayOpen" });
    await closeQuranDay(boss.id);
    await prisma.enrollment.updateMany({ where: { studentId: h.studentId }, data: { suspendedAt: new Date() } });
    expect((await expelPreview(boss, h.studentId)).paused).toBe(true);
    expect(await go(boss, h)).toEqual({ accountDeleted: true });
  });
});
