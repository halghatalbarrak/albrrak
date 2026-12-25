import { randomUUID } from "node:crypto";
import { MuddakirStaffRole, PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as statement } from "@/app/api/me/points/route";
import { GET as readValues, PUT as writeValues } from "@/app/api/points/values/route";
import { POST as decide } from "@/app/api/muddakir/quran-day/absence/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { getBalance } from "../economy";
import { assignToListener } from "../muddakir-listeners";
import { ensureMuddakirProfile } from "../muddakir-profile";
import type { PointsStatement } from "../points-statement";
import { closeQuranDay, openQuranDay, recordQuranDay } from "../quran-day";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { hasadWorld } from "../testing/hasad";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => { await resetDb(); });
afterAll(() => prisma.$disconnect());
const muddakir = async () => {
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id;
};

const login = async (userId: string) => {
  const authId = `points-${++seq}`;
  await prisma.user.update({ where: { id: userId }, data: { authId } });
  return { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" };
};
async function person(roles: Role[] = [], staff?: MuddakirStaffRole) {
  const user = await createUser(prisma, { roles });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, headers: await login(user.id) };
}
async function hafiz(pages = 21) {
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId, startedAt: new Date() } });
  await prisma.muddakirFace.createMany({ data: Array.from({ length: pages }, (_, i) => ({ studentId: student.id, page: i + 1, state: "IN_REVIEW" as const })) });
  return { id: user.id, studentId: student.id, headers: await login(user.id) };
}
const guardianOf = async (studentId: string) => {
  const g = await person([Role.GUARDIAN]);
  await prisma.guardianLink.create({ data: { guardianId: g.id, studentId, status: "ACTIVE" } });
  return g;
};
const see = (p: { headers: HeadersInit }, child?: string) => statement(new Request(`http://t/${child ? `?child=${child}` : ""}`, { headers: p.headers }));
const read = async (p: { headers: HeadersInit }, child?: string) => (await (await see(p, child)).json()) as PointsStatement;
const rowsOf = (s: PointsStatement) => s.days.flatMap((d) => d.rows);
async function give(studentId: string, amount: number, by: string, note: string | null = null) {
  const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: amount, grantSource: PointGrantSource.ADMIN } });
  await prisma.pointTransaction.create({ data: { studentId, pointItemId: item.id, amount, grantSource: PointGrantSource.ADMIN, grantedByUserId: by, note } });
}

describe("نقاط اليوم القرآنيّ", () => {
  async function scene(count: number, listenerIsHafiz = false) {
    await muddakir();
    const boss = await person([Role.SUPER_ADMIN]), l = listenerIsHafiz ? await hafiz() : await person();
    await prisma.muddakirListener.create({ data: { userId: l.id, inviteId: "i" } });
    const list = [];
    for (let i = 0; i < count; i++) list.push(await hafiz());
    await assignToListener(boss.id, l.id, list.map((h) => h.studentId));
    return { boss, l, list, dayId: await openQuranDay(boss.id) };
  }
  const press = (dayId: string, studentId: string, hizb: number, type: string, targetId?: string) =>
    ({ clientEventId: randomUUID(), type, occurredAt: new Date(Date.now() - 1000).toISOString(), payload: { dayId, studentId, hizb, ...(targetId ? { targetId } : {}) } });
  /** جزءٌ كامل بهذا العدد من الأخطاء، يكمله المسمّع ولو توقّف. */
  const juz = (dayId: string, studentId: string, errors: number) =>
    [...Array.from({ length: errors }, () => press(dayId, studentId, 1, "ERROR")), press(dayId, studentId, 1, "DONE"), press(dayId, studentId, 2, "DONE")];

  it("التقييم عند الإغلاق: مميّز وناجح وراسب ودون الجزء، ولا يتكرّر", async () => {
    const { boss, l, list: [a, b, c, d], dayId } = await scene(4);
    await recordQuranDay(l.id, [...juz(dayId, a!.studentId, 2), ...juz(dayId, b!.studentId, 3), ...juz(dayId, c!.studentId, 11), press(dayId, d!.studentId, 1, "DONE")]);
    expect(await getBalance(a!.studentId, prisma)).toBe(0);
    await closeQuranDay(boss.id);
    const balances = () => Promise.all([a, b, c, d].map((h) => getBalance(h!.studentId, prisma)));
    expect(await balances()).toEqual([500, 100, 0, 0]);
    expect(rowsOf(await read(b!)).find((r) => r.rule === "QURAN_DAY")).toMatchObject({ code: "QURAN_DAY_PASS", amount: 100, facts: { errors: 3, excellentMax: 2 } });
    expect(rowsOf(await read(c!)).find((r) => r.rule === "QURAN_DAY")).toMatchObject({ code: "QURAN_DAY_FAIL", amount: 0, state: "NONE" });
    // وصل بعد الإغلاق خطأٌ وقع قبله: ينزل المميّز إلى ناجح.
    await recordQuranDay(l.id, [press(dayId, a!.studentId, 2, "ERROR")]);
    expect(await balances()).toEqual([100, 100, 0, 0]);
  });

  it("من سمّع لستّةٍ له 30، وتُعكس إن أُلغي التسميع", async () => {
    const { boss, l, list, dayId } = await scene(6, true);
    const marks = list.map((h) => press(dayId, h.studentId, 1, "DONE"));
    await recordQuranDay(l.id, [...marks, press(dayId, list[0]!.studentId, 2, "DONE")]);
    const own = (l as Awaited<ReturnType<typeof hafiz>>).studentId;
    await prisma.quranDayApology.create({ data: { studentId: own, submittedBy: l.id, reason: "تجربة", status: "ACCEPTED" } });
    await closeQuranDay(boss.id);
    expect(await getBalance(own, prisma)).toBe(30);
    await recordQuranDay(l.id, [press(dayId, list[5]!.studentId, 1, "UNDO", marks[5]!.clientEventId)]);
    expect(await getBalance(own, prisma)).toBe(25);
  });

  it("من حُضِّر غائباً يُخصم منه 100 ولا ينزل تحت الصفر؛ والإعادة لا تردّها، وخطأ التحضير يردّها", async () => {
    const { boss, list: [a, b, c], dayId } = await scene(3);
    await give(a!.studentId, 40, boss.id); await give(b!.studentId, 300, boss.id); await give(c!.studentId, 300, boss.id);
    for (const h of [a!, b!]) await prisma.quranDayAttendance.create({ data: { dayId, studentId: h.studentId, status: "ABSENT", markedBy: boss.id } });
    await closeQuranDay(boss.id, [a!, b!, c!].map((h) => h.studentId));
    const balances = () => Promise.all([a, b, c].map((h) => getBalance(h!.studentId, prisma)));
    expect(await balances()).toEqual([0, 200, 300]); // من لم يُحضَّر لا خصم عليه
    expect(rowsOf(await read(a!)).find((r) => r.rule === "QURAN_ABSENT")).toMatchObject({ amount: -40, facts: { asked: 100 } });

    const { id } = await prisma.quranDaySuspension.findFirstOrThrow({ where: { studentId: b!.studentId } });
    const act = (p: { headers: HeadersInit }, action: string) => decide(new Request("http://t/", { method: "POST", headers: p.headers, body: JSON.stringify({ action, id }) }));
    expect((await act(await person([], "MANAGER"), "attended")).status).toBe(403);
    expect((await act(boss, "restore")).status).toBe(200);
    expect(await balances()).toEqual([0, 200, 300]);
    expect((await act(boss, "attended")).status).toBe(200);
    expect(await balances()).toEqual([0, 300, 300]);
    expect((await act(boss, "attended")).status).toBe(400);
    const s = await read(b!);
    expect([s.balance, s.earned, s.deducted, s.spent]).toEqual([300, 300, 0, 0]);
  });
});

describe("كشف نقاطي", () => {
  it("الرصيد وما كُسب وما خُصم وما صُرف، والسبب من سجلّه، والقديم «غير مسجّل»", async () => {
    const s = await hasadWorld();
    const { userId } = await prisma.student.findUniqueOrThrow({ where: { id: s.student } });
    const me = { headers: await login(userId) };
    await give(s.student, 50, s.manager.id, "نشاطٌ مميّز"); await give(s.student, -10, s.manager.id);
    const old = await prisma.pointItem.create({ data: { nameAr: "قديم", value: 5, grantSource: PointGrantSource.AUTO } });
    await prisma.pointTransaction.create({ data: { studentId: s.student, pointItemId: old.id, amount: 5, grantSource: PointGrantSource.AUTO } });
    await prisma.pointItem.create({ data: { id: "system-market-purchase", nameAr: "شراء", value: 1, grantSource: PointGrantSource.ADMIN } });
    await prisma.pointTransaction.create({ data: { studentId: s.student, pointItemId: "system-market-purchase", amount: -20, grantSource: PointGrantSource.ADMIN, note: "جَنْي: كرة" } });
    await s.hifz(6, 87, 114, 6);
    await s.harvest((await s.openCaseOf()).id, 6);
    await s.harvest((await s.openCaseOf()).id, 5);
    await s.hifz(5, 78, 86, 17);
    await s.harvest((await s.openCaseOf()).id);

    const got = await read(me), rows = rowsOf(got);
    expect([got.balance, got.earned, got.deducted, got.spent]).toEqual([125, 155, 10, 20]);
    expect(got.balance).toBe(await getBalance(s.student, prisma));
    const of = (code: string) => rows.filter((r) => r.code === code);
    expect(of("GIVEN_BY").map((r) => [r.amount, r.text])).toEqual(expect.arrayContaining([[50, "نشاطٌ مميّز"], [-10, null]]));
    expect(of("UNKNOWN")).toMatchObject([{ amount: 5, item: "قديم" }]);
    expect(of("BOUGHT")).toMatchObject([{ rule: "BAYDAR", amount: -20, text: "كرة" }]);
    expect(of("HASAD_HIZB_FAIL")).toMatchObject([{ state: "NONE", facts: { attempt: 1 } }]);
    expect(of("HASAD_HIZB_PASS")).toMatchObject([{ amount: 100 }]);
    expect(of("HASAD_WAITING")).toMatchObject([{ state: "PENDING", amount: 0 }]);
    expect(got.earn.groups).toEqual(["hasad"]);
    expect(got.streak).toBeNull();
  });

  it("لا يرى أحدٌ كشف غيره: وليّه وحده، والإدارة والمعلّم وطالبٌ آخر يُرفضون، وكشف الحافظ له وحده", async () => {
    await muddakir();
    const s = await createStudent(prisma), other = await createStudent(prisma), h = await hafiz();
    const mine = { headers: await login(s.user.id) }, g = await guardianOf(s.student.id), hg = await guardianOf(h.studentId);
    expect((await see(mine)).status).toBe(200);
    expect((await see(g, s.student.id)).status).toBe(200);
    for (const p of [await person([Role.SUPER_ADMIN]), await person([Role.TEACHER]), { headers: await login(other.user.id) }, hg, h]) expect((await see(p, s.student.id)).status).toBe(403);
    expect((await see(h)).status).toBe(200);
    expect((await see(hg, h.studentId)).status).toBe(403);
    expect((await see(g)).status).toBe(403); // ليس طالباً
    expect((await statement(new Request("http://t/"))).status).toBe(401);
  });

  it("الحافظ يرى ما ينتظر التأكيد وما لم يأخذه ومداومته", async () => {
    await muddakir();
    const h = await hafiz(1), today = makkahDayDate(new Date());
    const start = new Date(Date.now() - 2 * 86_400_000);
    await prisma.enrollment.updateMany({ where: { studentId: h.studentId }, data: { startedAt: start } });
    const first = makkahDayDate(start);
    await prisma.muddakirDay.create({ data: { studentId: h.studentId, dayDate: new Date(`${first}T00:00:00Z`), completedAt: start, reviewDone: true } });
    const got = await read(h);
    const row = rowsOf(got).find((r) => r.day === first && r.rule === "WARD")!;
    expect(["PENDING", "NONE"]).toContain(row.state); // بحسب أسبوع اللقاء اليوم
    expect(got).toMatchObject({ balance: 0, streak: { goal: 7 } });
    expect(got.days.every((d) => d.day <= today)).toBe(true);
    expect(got.earn.groups).toEqual(["daily", "quran"]);
  });
});

describe("قيم النقاط", () => {
  it("إدارة المنصّة تضبط الكلّ، ومدير مُدَّكِر نقاط برنامجه، وغيرهما 403", async () => {
    const put = (p: { headers: HeadersInit }, body: object) => writeValues(new Request("http://t/", { method: "PUT", headers: p.headers, body: JSON.stringify(body) }));
    const boss = await person([Role.SUPER_ADMIN]), manager = await person([], "MANAGER");
    expect((await put(boss, { ward: 8, hizbPass: 150 })).status).toBe(200);
    expect((await put(manager, { ward: 6 })).status).toBe(200);
    expect((await put(manager, { hizbPass: 1 })).status).toBe(403);
    expect((await put(boss, { ward: -1 })).status).toBe(400);
    expect((await put(boss, { returnPercent: 101 })).status).toBe(400);
    for (const p of [await person([Role.TEACHER]), await person([], "ADMIN")]) {
      expect((await put(p, { ward: 1 })).status).toBe(403);
      expect((await readValues(new Request("http://t/", { headers: p.headers }))).status).toBe(403);
    }
    const seen = (await (await readValues(new Request("http://t/", { headers: manager.headers }))).json()) as { groups: string[]; values: Record<string, number> };
    expect(seen.groups).toEqual(["daily", "quran"]);
    expect(seen.values).toMatchObject({ ward: 6, hizbPass: 150 });
  });
});
