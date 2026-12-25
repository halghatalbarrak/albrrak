import { AttendanceStatus, AutoEventType, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET } from "@/app/api/admin/economy/report/route";
import { getPointsReality } from "../points-reality";
import { mintJwt } from "../testing/auth";
import { createCircle, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-14T09:00:00Z"); // الخميس
const at = (day: string) => new Date(`${day}T10:00:00Z`);

async function scaffold() {
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const circle = await createCircle(prisma);
  const item = await prisma.pointItem.create({ data: { nameAr: "إتقان", value: 10, grantSource: "TEACHER" } });
  const never = await prisma.pointItem.create({ data: { nameAr: "لم يُمنح", value: 5, grantSource: "TEACHER" } });
  await prisma.pointItem.create({ data: { id: "system-market-purchase", nameAr: "جَنْي", value: -1, grantSource: "AUTO" } });
  const [a, b] = [(await createStudent(prisma)).student, (await createStudent(prisma)).student];
  const give = (studentId: string, day: string, amount: number, x: { pointItemId?: string; note?: string } = {}) =>
    prisma.pointTransaction.create({ data: { studentId, pointItemId: item.id, amount, grantSource: "TEACHER", createdAt: at(day), ...x } });
  const present = (studentId: string, day: string, status: AttendanceStatus = AttendanceStatus.PRESENT) =>
    prisma.attendance.create({ data: { studentId, circleId: circle.id, date: new Date(`${day}T00:00:00Z`), status, recordedBy: manager.id } });
  return { manager, item, never, a, b, give, present };
}

describe("واقع النقاط", () => {
  it("المتوسّط والوسيط وأعلى يوم وبلوغ 22: أيّام الحلقات وحدها، وحضورٌ بلا نقاط صفر", async () => {
    const s = await scaffold();
    await s.give(s.a.id, "2026-05-12", 20); await s.give(s.a.id, "2026-05-12", 4); // 24
    await s.give(s.a.id, "2026-05-13", 30); // 30
    await s.give(s.b.id, "2026-05-13", 8); await s.give(s.b.id, "2026-05-13", -2); // 6
    await s.present(s.b.id, "2026-05-14"); // 0
    await s.present(s.a.id, "2026-05-14", AttendanceStatus.ABSENT_UNEXCUSED); // لا يُحسب
    await s.give(s.a.id, "2026-05-15", 99); // الجمعة: ليس يوم حلقة
    const r = await getPointsReality(s.manager.id, NOW, prisma);
    expect(r.recent).toEqual({ days: 4, average: 15, median: 15, best: 30, reachedStudents: 1, reachedTimes: 2 });
    expect(r.all).toEqual(r.recent);
  });

  it("الصرف والحجز وما عُكس ليست منحاً، ويوم المنح الآليّ يوم حدثه", async () => {
    const s = await scaffold();
    const wrong = await s.give(s.a.id, "2026-05-13", 22), right = await s.give(s.a.id, "2026-05-14", 10);
    await prisma.autoGrant.create({ data: { eventType: AutoEventType.HIFZ_DONE, sourceRef: "2026-05-13", studentId: s.a.id, pointTransactionId: wrong.id, reversedAt: NOW } });
    await s.give(s.a.id, "2026-05-13", -22, { note: "عكس تلقائيّ لتغيير حالة اليوم (HIFZ_DONE)" });
    await prisma.autoGrant.create({ data: { eventType: AutoEventType.HIFZ_DONE, sourceRef: "2026-05-12", studentId: s.a.id, pointTransactionId: right.id } });
    await s.give(s.a.id, "2026-05-14", -4, { pointItemId: "system-market-purchase" });
    const r = await getPointsReality(s.manager.id, NOW, prisma);
    expect(r.recent).toMatchObject({ days: 1, average: 10, best: 10, reachedTimes: 0 });
    expect(r.top).toMatchObject([{ balance: 6, since: "2026-05-12" }]);
    expect(r.months.map((m) => [m.granted, m.left])).toEqual([[10, 6]]);
    expect(r.items.map((i) => [i.name, i.times])).toEqual([["إتقان", 1], ["لم يُمنح", 0]]);
  });

  it("الشهور الأحدث أوّلاً، والأقدم يُصرف أوّلاً، ومجموع الباقي هو الأرصدة", async () => {
    const s = await scaffold();
    await s.give(s.a.id, "2026-03-02", 50); await s.give(s.a.id, "2026-05-12", 30); await s.give(s.b.id, "2026-05-12", 7);
    await s.give(s.a.id, "2026-05-13", -40, { pointItemId: "system-market-purchase" });
    const r = await getPointsReality(s.manager.id, NOW, prisma);
    expect(r.months.map((m) => [m.granted, m.left])).toEqual([[37, 37], [50, 10]]);
    expect(r.top.map((x) => [x.balance, x.since])).toEqual([[40, "2026-03-02"], [7, "2026-05-12"]]);
  });

  it("للإدارة وحدها، ولا يكتب شيئاً", async () => {
    const s = await scaffold();
    await s.give(s.a.id, "2026-05-12", 5);
    const call = async (roles: Role[], authId: string) => {
      await createUser(prisma, { roles, authId });
      return GET(new Request("http://t/x", { headers: { authorization: `Bearer ${await mintJwt(authId)}` } }));
    };
    const before = [await prisma.pointTransaction.findMany(), await prisma.event.count(), await prisma.auditLog.count()];
    expect((await call([Role.SUPER_ADMIN], "real-1")).status).toBe(200);
    for (const [i, role] of [Role.TEACHER, Role.GUARDIAN, Role.STUDENT, Role.DONOR, Role.SELLER, Role.TECH_ADMIN].entries()) expect((await call([role], `real-x${i}`)).status, role).toBe(403);
    expect((await GET(new Request("http://t/x"))).status).toBe(401);
    expect([await prisma.pointTransaction.findMany(), await prisma.event.count(), await prisma.auditLog.count()]).toEqual(before);
  });
});
