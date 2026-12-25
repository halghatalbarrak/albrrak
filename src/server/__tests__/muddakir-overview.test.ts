import { AutoEventType, MuddakirStaffRole, NoteCategory, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as overviewGET } from "@/app/api/muddakir/overview/route";
import { getAdminHome } from "../admin-home";
import { ingestEvents, type DeviceEvent } from "../muddakir-events";
import { hafizDays } from "../muddakir-history";
import { getMuddakirOverview } from "../muddakir-overview";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { getCirclesDay } from "../report-daily";
import { listJourneyStudents } from "../student-journey";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-06-10T09:00:00Z"); // الأربعاء ظهراً بمكّة
const at = (date: string) => `${date}T09:00:00.000Z`;
let seq = 0;
const ev = (type: string, date: string, payload?: object): DeviceEvent => ({ clientEventId: `e${seq++}`, type, occurredAt: at(date), ...(payload && { payload }) }) as DeviceEvent;

async function hafiz(startedAt: string, circleId: string | null = null) {
  const program = await prisma.program.findUnique({ where: { key: ProgramKey.MUDDAKIR } }) ?? await createProgram(prisma, ProgramKey.MUDDAKIR);
  const { user, student } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state: "IN_MARAQI" } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId: program.id, circleId, startedAt: new Date(at(startedAt)) } });
  return { user, student };
}

describe("رئيسيّة «المُدَّكِر»", () => {
  it("ورد اليوم والمتأخّرون من الأحداث، وسبعة أيّامٍ بلا إجازة", async () => {
    const done = await hafiz("2026-06-01"), late = await hafiz("2026-06-01"), fresh = await hafiz("2026-06-10");
    for (const d of ["03", "04", "05", "06", "07", "08", "09", "10"])
      await ingestEvents({ actorUserId: done.user.id, events: [ev("DAY_COMPLETE", `2026-06-${d}`)] }, prisma, new Date(at(`2026-06-${d}`)));
    // أحداثٌ بلا إتمامٍ ليومين، وعذرٌ ليوم؛ وما سواها بلا تسجيل.
    await ingestEvents({ actorUserId: late.user.id, events: [ev("REVIEW_DONE", "2026-06-05"), ev("REVIEW_DONE", "2026-06-06")] }, prisma, NOW);
    await prisma.muddakirEvent.create({ data: { studentId: late.student.id, clientEventId: "x", type: "EXCUSE", dayDate: new Date("2026-06-07"), occurredAt: new Date(at("2026-06-07")), payload: { reason: "ILLNESS" } } });

    const o = await getMuddakirOverview(prisma, NOW);
    const row = (id: string) => o.hafiz.find((h) => h.studentId === id)!;
    expect(o.hafiz).toHaveLength(3);
    expect(row(done.student.id)).toMatchObject({ today: "done", missed: 0 });
    // ٠٣ و٠٤ و٠٨ بلا تسجيل، و٠٥ و٠٦ لم تُتمّ، و٠٧ معذور، و٠٩ ما زال قضاؤها ممكناً اليوم.
    expect(row(late.student.id)).toMatchObject({ today: "open", missed: 5, unrecorded: 3 });
    expect(row(fresh.student.id)).toMatchObject({ today: "open", missed: 0 }); // لا يُحسب عليه ما قبل التحاقه
  });

  it("القضاء في اليوم التالي يُحتسب، وأيّام انقطاع القيد لا تُعدّ", async () => {
    const h = await hafiz("2026-06-05");
    await ingestEvents({ actorUserId: h.user.id, events: [ev("MAKEUP_COMPLETE", "2026-06-07", { makeupForDate: "2026-06-06" })] }, prisma, NOW);
    const days = await hafizDays(h.student.id, null, prisma, NOW);
    expect(days.find((d) => d.date === "2026-06-06")!.status).toBe("MADE_UP");
    expect(days.some((d) => d.date === "2026-06-05")).toBe(false); // يوم الالتحاق بلا تسجيل

    await prisma.enrollment.updateMany({ where: { studentId: h.student.id }, data: { endedAt: new Date(at("2026-06-07")) } });
    expect((await hafizDays(h.student.id, null, prisma, NOW)).at(-1)!.date).toBe("2026-06-07");
  });

  it("للمدير والإداريّ، ولا يفتحها المشرف ولا المعلّم", async () => {
    await createProgram(prisma, ProgramKey.MUDDAKIR);
    const call = async (roles: Role[], staff?: MuddakirStaffRole) => {
      const user = await createUser(prisma, { roles, authId: `overview-${seq++}` });
      if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
      return (await overviewGET(new Request("http://t/", { headers: { authorization: `Bearer ${await mintJwt(user.authId!)}` } }))).status;
    };
    expect(await call([Role.CIRCLE_MANAGER])).toBe(200);
    expect(await call([], MuddakirStaffRole.MANAGER)).toBe(200);
    expect(await call([], MuddakirStaffRole.ADMIN)).toBe(200);
    expect(await call([], MuddakirStaffRole.SUPERVISOR)).toBe(403);
    expect(await call([Role.TEACHER])).toBe(403);
  });
});

describe("لا تختلط أرقام الوضعين", () => {
  it("الحلقات: العصر والمغرب بلا حفّاظ المُدَّكِر ونقاط وردهم، ولو كانت لأحدهم حلقة", async () => {
    const program = await createProgram(prisma, ProgramKey.MARAQI);
    const circle = (nameAr: string, timeSlot: "ASR" | "ISHA") => prisma.circle.create({ data: { nameAr, timeSlot, gender: "MALE", programId: program.id } });
    const asr = await circle("حلقة العصر", "ASR"), isha = await circle("حلقة العشاء", "ISHA");
    const only = await hafiz("2026-06-01"), both = await hafiz("2026-06-01", asr.id);
    const other = await createStudent(prisma);
    await prisma.student.update({ where: { id: other.student.id }, data: { state: "IN_MARAQI" } });
    await prisma.enrollment.create({ data: { studentId: other.student.id, circleId: isha.id, programId: program.id } });
    // حلقةٌ كلّ من فيها حفّاظٌ لا تظهر في الحلقات، ففيها طالبٌ من طلابها.
    const boy = await createStudent(prisma);
    await prisma.student.update({ where: { id: boy.student.id }, data: { state: "IN_MARAQI" } });
    await prisma.enrollment.create({ data: { studentId: boy.student.id, circleId: asr.id, programId: program.id } });
    const manager = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 5, grantSource: "ADMIN" } });
    const point = (studentId: string, amount: number) => prisma.pointTransaction.create({ data: { studentId, pointItemId: item.id, amount, grantSource: "ADMIN", createdAt: NOW } });
    await point(only.student.id, 50);
    const ward = await point(both.student.id, 30);
    await point(both.student.id, 5);
    await prisma.autoGrant.create({ data: { eventType: AutoEventType.MUDDAKIR_DAY_COMPLETE, sourceRef: "d", studentId: both.student.id, pointTransactionId: ward.id } });
    await prisma.studentNote.create({ data: { studentId: only.student.id, circleId: asr.id, authorId: manager.id, category: NoteCategory.OTHER, body: "ملاحظة" } });

    const home = await getAdminHome({ id: manager.id, roles: [Role.SUPER_ADMIN] }, NOW, prisma);
    expect(home.circles.map((c) => c.id)).toEqual([asr.id]);
    expect(home.kpis).toMatchObject({ students: 1, points: 0 });
    expect(home.notes).toEqual([]);
    expect(JSON.stringify(home)).not.toContain(only.student.id);
    expect(home).not.toHaveProperty("muddakir");

    const day = await getCirclesDay(null, "2026-06-10");
    expect(JSON.stringify(day)).toContain(asr.id);
    expect(JSON.stringify(day)).not.toContain(isha.id);
    expect((await listJourneyStudents({ id: manager.id, roles: [Role.SUPER_ADMIN] }, "circles", prisma)).map((s) => s.id).sort()).toEqual([boy.student.id, other.student.id].sort());
    expect((await getMuddakirOverview(prisma, NOW)).hafiz.map((h) => h.studentId).sort()).toEqual([only.student.id, both.student.id].sort());
  });
});
