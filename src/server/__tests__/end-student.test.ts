import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET, PATCH } from "@/app/api/admin/users/[id]/route";
import { getMyPage } from "../me";
import { enrolledHafizIds, ensureMuddakirProfile } from "../muddakir-profile";
import { activeStaffRoles } from "../muddakir-staff";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";
import { listUsers } from "../user-management";

let programId: string, seq = 0;
beforeEach(async () => { await resetDb(); programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id; });
afterAll(() => prisma.$disconnect());

async function admin(role: Role = Role.SUPER_ADMIN) {
  const authId = `end-${++seq}`;
  const user = await createUser(prisma, { roles: [role], authId });
  const headers = { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" };
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  return {
    id: user.id,
    get: async (id: string) => (await GET(new Request("http://t/", { headers }), ctx(id))).json(),
    patch: async (id: string, body: object) => (await PATCH(new Request("http://t/", { method: "PATCH", headers, body: JSON.stringify(body) }), ctx(id))).status,
  };
}
async function hafiz() {
  const { user, student } = await createStudent(prisma);
  await prisma.user.update({ where: { id: user.id }, data: { roles: [Role.STUDENT] } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId } });
  await prisma.muddakirFace.create({ data: { studentId: student.id, page: 1, state: "IN_RIBAT" } });
  const item = await prisma.pointItem.create({ data: { nameAr: `بند ${++seq}`, value: 5, grantSource: "ADMIN" } });
  await prisma.pointTransaction.create({ data: { studentId: student.id, pointItemId: item.id, amount: 5, grantSource: "ADMIN" } });
  return { userId: user.id, id: student.id };
}

describe("إنهاء صفة الحافظ والطالب بلا حذف", () => {
  it("يصير إداريّاً فقط في حفظٍ واحد، ويبقى حفظه ونقاطه", async () => {
    const a = await admin(), h = await hafiz(), sup = await createUser(prisma, {});
    await prisma.muddakirSupervision.create({ data: { studentId: h.id, supervisorId: sup.id } });
    expect(await a.get(h.userId)).toMatchObject({ hafiz: true, counts: { faces: 1, points: 5, pointMoves: 1 } });

    expect(await a.patch(h.userId, { roles: [], muddakirRoles: ["ADMIN"], endStudent: true })).toBe(200);
    expect(await activeStaffRoles(prisma, h.userId)).toEqual([MuddakirStaffRole.ADMIN]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: h.userId } })).roles).toEqual([]);
    expect((await enrolledHafizIds(prisma)).has(h.id)).toBe(false);
    expect(await prisma.muddakirSupervision.count({ where: { studentId: h.id, endedAt: null } })).toBe(0);
    expect(await getMyPage(h.userId, prisma)).toMatchObject({ student: null, isMuddakirHafiz: false });
    expect((await listUsers(a.id, prisma)).find((u) => u.id === h.userId)).toMatchObject({ isStudent: false, isMuddakirHafiz: false });
    // السجلّ كما كان.
    expect(await a.get(h.userId)).toMatchObject({ hafiz: false, student: false, counts: { faces: 1, points: 5, pointMoves: 1 } });
  });

  it("إن رُدّ لم يتغيّر شيء: برنامج حصادٍ مفتوح", async () => {
    const a = await admin(), h = await hafiz();
    const day = await prisma.quranDay.create({ data: { openedBy: a.id } });
    await prisma.quranDayAttendance.create({ data: { dayId: day.id, studentId: h.id, status: "PRESENT", markedBy: a.id } });
    expect(await a.patch(h.userId, { roles: [], muddakirRoles: ["ADMIN"], endStudent: true })).toBe(400);
    expect(await activeStaffRoles(prisma, h.userId)).toEqual([]);
    expect((await enrolledHafizIds(prisma)).has(h.id)).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: h.userId } })).roles).toEqual([Role.STUDENT]);
  });

  it("المدير التقنيّ وحده لا ينهي صفة حافظ", async () => {
    const t = await admin(Role.TECH_ADMIN), h = await hafiz();
    expect(await t.patch(h.userId, { roles: [Role.REGISTRAR], muddakirRoles: [], endStudent: true })).toBe(403);
    expect((await enrolledHafizIds(prisma)).has(h.id)).toBe(true);
  });

  it("نزع دور العريف ينهي تعيينه في حلقته", async () => {
    const a = await admin(), u = await createUser(prisma, { roles: [Role.ARIF] }), circle = await createCircle(prisma);
    await prisma.arifAppointment.create({ data: { circleId: circle.id, arifUserId: u.id, appointedBy: a.id } });
    expect(await a.patch(u.id, { roles: [], muddakirRoles: ["ADMIN"] })).toBe(200);
    expect(await prisma.arifAppointment.count({ where: { arifUserId: u.id, endedAt: null } })).toBe(0);
  });

  it("التعطيل يوقف الدخول ولا يحذف", async () => {
    const a = await admin(), h = await hafiz();
    expect(await a.patch(h.userId, { isActive: false })).toBe(200);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: h.userId } })).toMatchObject({ isActive: false, deletedAt: null });
    expect(await a.get(h.userId)).toMatchObject({ counts: { faces: 1, points: 5 } });
  });
});
