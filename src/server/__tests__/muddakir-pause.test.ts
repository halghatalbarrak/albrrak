import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET, POST } from "@/app/api/muddakir/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { rankProgram } from "../display/ranking";
import { muddakirDayMarks } from "../gamification/day-marks";
import { ingestEvents } from "../muddakir-events";
import { hafizDays } from "../muddakir-history";
import { listenerView, getListenersAdmin, assignToListener } from "../muddakir-listeners";
import type { HafizRow } from "../muddakir-enrollment";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { hafizHomeForUser } from "../muddakir-today-view";
import { suspendedDays } from "../quran-day-suspension";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => { await resetDb(); programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id; });
afterAll(() => prisma.$disconnect());

const DAY = 86_400_000;
const ago = (n: number) => new Date(Date.now() - n * DAY);
async function person(roles: Role[], staff?: MuddakirStaffRole) {
  const authId = `pause-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  const headers = { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" };
  return { id: user.id, headers, post: async (body: object) => (await POST(new Request("http://t/", { method: "POST", headers, body: JSON.stringify(body) }))).status };
}
async function hafiz() {
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.muddakirTrial.update({ where: { studentId: student.id }, data: { startsOn: ago(30), endsOn: ago(3) } }); // ملتحقٌ منذ 30 يوماً
  await prisma.enrollment.create({ data: { studentId: student.id, programId, startedAt: ago(30) } });
  return { user, id: student.id };
}
const rows = async (p: { headers: HeadersInit }) => ((await (await GET(new Request("http://t/", { headers: p.headers }))).json()) as { hafiz: HafizRow[] }).hafiz;

describe("التعليق المؤقّت", () => {
  it("لمدير البرنامج وإدارة المنصّة وحدهم", async () => {
    const h = await hafiz(), body = { action: "pause", studentId: h.id };
    for (const [roles, staff] of [[[], MuddakirStaffRole.ADMIN], [[], MuddakirStaffRole.SUPERVISOR], [[Role.TEACHER], undefined]] as const)
      expect(await (await person([...roles], staff)).post(body)).toBe(403);
    expect((await prisma.enrollment.findFirstOrThrow()).suspendedAt).toBeNull();
    expect(await (await person([], MuddakirStaffRole.MANAGER)).post(body)).toBe(200);
    expect(await (await person([Role.CIRCLE_MANAGER])).post({ ...body, action: "return" })).toBe(200);
  });

  it("يخرج من التوزيع والترتيب وشاشة المسمّع، ويبقى إسناده وسجلّه، ويعود كما كان", async () => {
    const m = await person([], MuddakirStaffRole.MANAGER), h = await hafiz(), other = await hafiz();
    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 5, grantSource: "ADMIN" } });
    await prisma.pointTransaction.createMany({ data: [h, other].map((x) => ({ studentId: x.id, pointItemId: item.id, amount: 5, grantSource: "ADMIN" as const })) });
    const l = await person([]);
    await prisma.muddakirListener.create({ data: { userId: l.id, inviteId: "i" } });
    await assignToListener(m.id, l.id, [h.id], prisma);

    expect(await m.post({ action: "pause", studentId: h.id, reason: " سفر " })).toBe(200);
    expect(await m.post({ action: "pause", studentId: h.id })).toBe(400); // معلّقٌ فعلاً
    expect((await rows(m)).find((r) => r.studentId === h.id)!.paused).toMatchObject({ reason: "سفر" });
    expect((await rankProgram(programId, prisma)).map((r) => r.studentId)).toEqual([other.id]);
    expect((await getListenersAdmin(prisma)).hafiz.map((x) => x.studentId)).toEqual([other.id]);
    expect((await listenerView(l.id, prisma)).hafiz).toEqual([]);
    await assignToListener(m.id, l.id, [other.id], prisma); // حفظ القائمة لا ينهي إسناد من لا يظهر فيها
    expect(await prisma.muddakirListening.count({ where: { studentId: h.id, endedAt: null } })).toBe(1);

    expect(await m.post({ action: "return", studentId: h.id })).toBe(200);
    expect((await rows(m)).every((r) => !r.paused)).toBe(true);
    expect((await rankProgram(programId, prisma))).toHaveLength(2);
    expect((await listenerView(l.id, prisma)).hafiz).toHaveLength(2);
  });

  it("أيّامه عذرٌ أثناء التعليق وبعد الإرجاع، وما قبله يبقى عليه", async () => {
    const m = await person([], MuddakirStaffRole.MANAGER), h = await hafiz(), other = await hafiz();
    await prisma.enrollment.updateMany({ where: { studentId: h.id }, data: { suspendedAt: ago(5), suspendedReason: "سفر" } });
    const on = (n: number) => makkahDayDate(ago(n));
    const check = async () => {
      const off = await suspendedDays(prisma, [h.id, other.id]);
      expect([off(h.id, on(6)), off(h.id, on(5)), off(h.id, on(1)), off(other.id, on(1))]).toEqual([false, true, true, false]);
      const days = new Map((await hafizDays(h.id, null, prisma)).map((d) => [d.date, d.status]));
      expect([days.get(on(8)), days.get(on(3))]).toEqual(["UNRECORDED", "EXCUSED"]);
    };
    await check();
    expect(await m.post({ action: "return", studentId: h.id })).toBe(200);
    await check();
    await prisma.muddakirDay.create({ data: { studentId: h.id, dayDate: new Date(`${on(7)}T00:00:00Z`), status: "COMPLETE" } });
    expect((await muddakirDayMarks(h.id, prisma, makkahDayDate(new Date()))).find((d) => d.date === on(3))!.status).toBe("EXCUSED");
  });

  it("شاشته مغلقةٌ برسالةٍ لا تتّهمه بالغياب، وما ضغطه قبل التعليق يُحفظ", async () => {
    const m = await person([], MuddakirStaffRole.MANAGER), h = await hafiz();
    await m.post({ action: "pause", studentId: h.id });
    await expect(hafizHomeForUser(h.user.id, prisma)).rejects.toMatchObject({ key: "hafizPaused" });
    const ev = (id: string, at: Date) => ({ clientEventId: id, type: "REVIEW_DONE", occurredAt: at.toISOString() }) as Parameters<typeof ingestEvents>[0]["events"][number];
    await expect(ingestEvents({ actorUserId: h.user.id, events: [ev("before", ago(1)), ev("after", new Date(Date.now() + 60_000))] }, prisma)).rejects.toMatchObject({ key: "hafizPaused" });
    expect((await prisma.muddakirEvent.findMany()).map((e) => e.clientEventId)).toEqual(["before"]);
  });
});
