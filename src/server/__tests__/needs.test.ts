import { Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { countContacts, needsForAdmin, openNeeds, saveNeed, sendContact, setContactHandled, setNeedClosed, waitingContacts } from "../needs";
import { createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const user = (...roles: Role[]) => createUser(prisma, { roles });

describe("احتياجات الحلقات", () => {
  it("يضيفها المدير ويغلقها، ويراها وليّ الأمر والمانح مفتوحةً وحدها", async () => {
    const manager = await user(Role.CIRCLE_MANAGER);
    const { id } = await saveNeed(manager, { title: " مصاحف ", count: 30, description: "للطلاب الجدد" }, prisma);
    for (const r of [Role.GUARDIAN, Role.DONOR]) expect(await openNeeds(await user(r), prisma)).toEqual([{ id, title: "مصاحف", count: 30, description: "للطلاب الجدد" }]);
    await saveNeed(manager, { id, title: "مصاحف", count: 40, description: "" }, prisma);
    expect(await openNeeds(manager, prisma)).toMatchObject([{ count: 40, description: null }]);
    await setNeedClosed(manager, id, true, prisma);
    expect(await openNeeds(await user(Role.DONOR), prisma)).toEqual([]);
    expect((await needsForAdmin(manager, prisma)).needs).toMatchObject([{ id }]);
    await setNeedClosed(manager, id, false, prisma);
    expect(await openNeeds(manager, prisma)).toHaveLength(1);
  });
  it("لا يضيف غير المدير ولا يغلق، ولا يراها الطالب والمعلّم", async () => {
    const { id } = await saveNeed(await user(Role.SUPER_ADMIN), { title: "كراسي", count: 5 }, prisma);
    for (const r of [Role.GUARDIAN, Role.DONOR, Role.TEACHER, Role.STUDENT]) {
      const a = await user(r);
      await expect(saveNeed(a, { title: "كراسي", count: 5 }, prisma)).rejects.toThrow();
      await expect(setNeedClosed(a, id, true, prisma)).rejects.toThrow();
      await expect(needsForAdmin(a, prisma)).rejects.toThrow();
    }
    for (const r of [Role.TEACHER, Role.STUDENT]) await expect(openNeeds(await user(r), prisma)).rejects.toThrow();
  });
  it("يرفض العنوان الفارغ والعدد غير الصحيح", async () => {
    const m = await user(Role.SUPER_ADMIN);
    for (const bad of [{ title: " ", count: 1 }, { title: "س", count: 0 }, { title: "س", count: 1.5 }, { title: "س", count: "x" }, { title: "س", count: 1, description: "و".repeat(201) }]) await expect(saveNeed(m, bad, prisma)).rejects.toThrow();
  });
});

describe("تواصل مع الإدارة", () => {
  it("تصل المدير باسم مرسلها، وتُعلَّم بعد التواصل", async () => {
    const donor = await user(Role.DONOR), manager = await user(Role.SUPER_ADMIN);
    await sendContact(donor, " أرغب في توفير المصاحف ", prisma);
    expect(await countContacts(prisma)).toBe(1);
    expect(await waitingContacts(prisma)).toMatchObject([{ name: donor.nameAsInId }]);
    const { messages } = await needsForAdmin(manager, prisma);
    expect(messages).toMatchObject([{ body: "أرغب في توفير المصاحف", name: donor.nameAsInId, handledAt: null }]);
    await expect(setContactHandled(donor, messages[0]!.id, true, prisma)).rejects.toThrow();
    await setContactHandled(manager, messages[0]!.id, true, prisma);
    expect(await countContacts(prisma)).toBe(0);
  });
  it("لا رسالة فارغة، ولا أكثر من خمسٍ تنتظر", async () => {
    const g = await user(Role.GUARDIAN);
    await expect(sendContact(g, "  ", prisma)).rejects.toThrow();
    await expect(sendContact(await user(Role.STUDENT), "نص", prisma)).rejects.toThrow();
    const sent = await Promise.allSettled(Array.from({ length: 7 }, () => sendContact(g, "نص", prisma)));
    expect(sent.filter((x) => x.status === "fulfilled")).toHaveLength(5);
  });
});
