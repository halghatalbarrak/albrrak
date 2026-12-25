import { ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { AuthorizationError, ValidationError } from "../errors";
import { fixLoginData, listLoginLinks, LOGIN_LINK_SENT, phoneForWhatsapp, sendLoginLink } from "../login-links";
import { fakeAuthProvider } from "../testing/auth";
import { createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const adult = new Date("2000-01-01"), child = new Date(Date.now() - 10 * 365 * 86_400_000);
let n = 100;
const nextPhone = () => `+9665000009${String(++n).slice(-2)}`;

async function programManager() {
  const u = await createUser(prisma, { roles: [] });
  await prisma.muddakirStaff.create({ data: { userId: u.id, role: "MANAGER", assignedBy: "test" } });
  return u.id;
}
async function hafiz(data: { phone?: string | null; birthDate?: Date | null; roles?: Role[] } = {}) {
  const program = await prisma.program.upsert({ where: { key: ProgramKey.MUDDAKIR }, update: {}, create: { key: ProgramKey.MUDDAKIR, nameAr: "المُدَّكِر" } });
  const { user, student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, programId: program.id } });
  return prisma.user.update({ where: { id: user.id }, data: { authId: null, email: null, phone: nextPhone(), birthDate: adult, ...data } });
}
async function guardian() {
  const { student } = await createStudent(prisma);
  const g = await createUser(prisma, { roles: [Role.GUARDIAN], authId: null });
  await prisma.guardianLink.create({ data: { guardianId: g.id, studentId: student.id } });
  return prisma.user.update({ where: { id: g.id }, data: { phone: nextPhone() } });
}
const send = (actor: string, tab: "HAFIZ" | "GUARDIAN", userId: string, fresh = false) => sendLoginLink(actor, { tab, userId, fresh }, prisma, fakeAuthProvider);
const linkIn = (message: string) => message.match(/token=(\w+)/)![1];

describe("من يرى ماذا", () => {
  it("مدير البرنامج ⟵ الحفّاظ وحدهم، والمشرف العام ⟵ الأولياء، والمدير العام ⟵ الاثنان، وغيرهم 403", async () => {
    const h = await hafiz(), g = await guardian(), manager = await programManager();
    const sup = (await createUser(prisma, { roles: [Role.SUPER_ADMIN] })).id, tech = (await createUser(prisma, { roles: [Role.TECH_ADMIN] })).id;
    const mine = await listLoginLinks(manager, null);
    expect([mine.tabs, mine.rows.map((r) => r.userId)]).toEqual([["HAFIZ"], [h.id]]);
    expect((await listLoginLinks(sup, null)).tabs).toEqual(["GUARDIAN"]);
    expect((await listLoginLinks(tech, null)).tabs).toEqual(["HAFIZ", "GUARDIAN"]);
    await expect(listLoginLinks(manager, "GUARDIAN")).rejects.toBeInstanceOf(AuthorizationError);
    await expect(send(manager, "GUARDIAN", g.id)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(send(manager, "HAFIZ", g.id)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(fixLoginData(manager, { tab: "HAFIZ", userId: g.id, phone: "0500000999" }, prisma, fakeAuthProvider)).rejects.toBeInstanceOf(AuthorizationError);
    for (const roles of [[Role.CIRCLE_MANAGER], [Role.TEACHER], [Role.GUARDIAN]])
      await expect(listLoginLinks((await createUser(prisma, { roles })).id, null)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("مدير البرنامج لا يُصدر رابطاً لحافظٍ له دور كادرٍ أو وظيفة مدّكر ⟵ 403 بلا أثر", async () => {
    const manager = await programManager();
    const teacher = await hafiz({ roles: [Role.STUDENT, Role.TEACHER] }), staff = await hafiz();
    await prisma.muddakirStaff.create({ data: { userId: staff.id, role: "EXAMINER", assignedBy: "test" } });
    for (const u of [teacher, staff]) {
      await expect(send(manager, "HAFIZ", u.id)).rejects.toBeInstanceOf(AuthorizationError);
      await expect(fixLoginData(manager, { tab: "HAFIZ", userId: u.id, phone: "0500000998" }, prisma, fakeAuthProvider)).rejects.toBeInstanceOf(AuthorizationError);
    }
    expect((await listLoginLinks(manager, null)).rows.map((r) => r.block)).toEqual(["STAFF", "STAFF"]);
    expect(await prisma.activationLink.count()).toBe(0);
  });
});

describe("الرسالة والرابط", () => {
  it("فيها الاسم والرابط والجوال بلا كلمة سرّ، وواتساب بصيغة 966، ويُسجَّل المرسل بلا الرابط", async () => {
    const h = await hafiz({ phone: "0500000950" }), manager = await programManager();
    const m = await send(manager, "HAFIZ", h.id);
    for (const part of [h.nameAsInId, "/activate?token=", "/login", "0500000950"]) expect(m.message).toContain(part);
    expect(m.whatsapp).toBe(`https://wa.me/966500000950?text=${encodeURIComponent(m.message)}`);
    const event = await prisma.event.findFirstOrThrow({ where: { type: LOGIN_LINK_SENT } });
    expect([event.actorId, event.subjectId]).toEqual([manager, h.id]);
    expect(JSON.stringify(event)).not.toContain(linkIn(m.message));
    expect((await listLoginLinks(manager, null)).rows[0]).toMatchObject({ status: "SENT", block: null, expired: false });
  });

  it("الضغط ثانيةً يعيد الرابط نفسه، و«رابط جديد» يُبطل القديم", async () => {
    const h = await hafiz(), manager = await programManager();
    const [a, b] = [linkIn((await send(manager, "HAFIZ", h.id)).message), linkIn((await send(manager, "HAFIZ", h.id)).message)];
    const fresh = linkIn((await send(manager, "HAFIZ", h.id, true)).message);
    expect(b).toBe(a);
    expect(fresh).not.toBe(a);
    const live = await prisma.activationLink.findMany({ where: { userId: h.id, expiresAt: { gt: new Date() } } });
    expect(live.map((l) => l.token)).toEqual([fresh]);
  });
});

describe("من لا يُرسل له", () => {
  it("يظهر بسببه، ويرفضه الخادم بلا حساب", async () => {
    const manager = await programManager();
    const cases = [
      [await hafiz({ phone: null }), "NO_PHONE"], [await hafiz({ phone: "05000" }), "BAD_PHONE"], [await hafiz({ birthDate: child }), "UNDER_13"], [await hafiz({ birthDate: null }), "NO_BIRTHDATE"],
    ] as const;
    const rows = (await listLoginLinks(manager, null)).rows;
    for (const [u, block] of cases) {
      expect(rows.find((r) => r.userId === u.id)?.block).toBe(block);
      await expect(send(manager, "HAFIZ", u.id)).rejects.toThrow();
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).authId).toBeNull();
    }
  });

  it("يُصحَّح الجوال وتاريخ الميلاد الناقص فيُرسل له؛ والمسجَّل لا يُغيَّر فلا يُتجاوز به شرط 13", async () => {
    const manager = await programManager();
    const h = await hafiz({ phone: "05000", birthDate: null }), young = await hafiz({ birthDate: child });
    await expect(fixLoginData(manager, { tab: "HAFIZ", userId: h.id, phone: "123" }, prisma, fakeAuthProvider)).rejects.toBeInstanceOf(ValidationError);
    await fixLoginData(manager, { tab: "HAFIZ", userId: h.id, phone: "0500000960", birthDate: "2000-01-01" }, prisma, fakeAuthProvider);
    expect((await send(manager, "HAFIZ", h.id)).whatsapp).toContain("wa.me/966500000960");
    await expect(fixLoginData(manager, { tab: "HAFIZ", userId: young.id, birthDate: "2000-01-01" }, prisma, fakeAuthProvider)).rejects.toBeInstanceOf(ValidationError);
  });

  it("صيغة الجوال", () => {
    expect(phoneForWhatsapp("0500000001")).toBe("966500000001");
    expect(phoneForWhatsapp("+201000000001")).toBe("201000000001");
    for (const bad of ["0112345678", "05000", "96650000000", "123456789012"]) expect(phoneForWhatsapp(bad)).toBeNull();
  });
});
