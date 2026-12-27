import { MuddakirFaceState, MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as listGET } from "@/app/api/muddakir/follow/route";
import { GET as journeyGET } from "@/app/api/muddakir/follow/[id]/route";
import { levelOf } from "@/lib/hafiz-follow";
import { getHafizFollow, getHafizJourney } from "../hafiz-follow";
import { ingestEvents, type DeviceEvent } from "../muddakir-events";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-06-10T09:00:00Z");
const at = (date: string) => `${date}T09:00:00.000Z`;
let seq = 0;
const ev = (type: string, date: string): DeviceEvent => ({ clientEventId: `f${seq++}`, type, occurredAt: at(date) }) as DeviceEvent;

async function hafiz(startedAt: string) {
  const program = await prisma.program.findUnique({ where: { key: ProgramKey.MUDDAKIR } }) ?? await createProgram(prisma, ProgramKey.MUDDAKIR);
  const { user, student } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state: "IN_MARAQI" } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId: program.id, startedAt: new Date(at(startedAt)) } });
  return { id: student.id, userId: user.id };
}
const staff = async (role: MuddakirStaffRole) => {
  const u = await createUser(prisma, { roles: [] });
  await prisma.muddakirStaff.create({ data: { userId: u.id, role, assignedBy: u.id } });
  return { ...u, roles: [] as Role[] };
};

describe("متابعة الحفّاظ", () => {
  it("علامة كلّ يومٍ من البيانات: أتمّ، وناقص، ولم يسجّل، ومعذور، وما لم يُحسم، وما قبل التحاقه", async () => {
    const h = await hafiz("2026-06-01"), fresh = await hafiz("2026-06-09");
    for (const d of ["03", "04", "08"]) await ingestEvents({ actorUserId: h.userId, events: [ev("DAY_COMPLETE", `2026-06-${d}`)] }, prisma, new Date(at(`2026-06-${d}`)));
    await ingestEvents({ actorUserId: h.userId, events: [ev("REVIEW_DONE", "2026-06-05")] }, prisma, NOW);
    await prisma.muddakirEvent.create({ data: { studentId: h.id, clientEventId: "x", type: "EXCUSE", dayDate: new Date("2026-06-07"), occurredAt: new Date(at("2026-06-07")), payload: { reason: "ILLNESS" } } });
    const boss = await staff("MANAGER");
    const { today, hafiz: rows } = await getHafizFollow(boss, prisma, NOW);
    const marks = (id: string) => rows.find((r) => r.studentId === id)!.marks;
    expect(today).toBe("2026-06-10");
    // 10 اليوم، 09 ما زال قضاؤه ممكناً، 08 أتمّ، 07 معذور، 06 لم يسجّل، 05 ناقص، 04 و03 أتمّ، 02 لم يسجّل، 01 يوم التحاقه.
    expect(marks(h.id)).toHaveLength(182);
    expect(marks(h.id).slice(0, 11)).toBe("WWDENPDDN--");
    expect(marks(fresh.id).slice(0, 3)).toBe("WW-");
    expect(levelOf(marks(fresh.id))).toBe("new");
  });

  it("المدير الكلّ، والمشرف حفّاظه وحدهم، وغيرهما ٤٠٣", async () => {
    const mine = await hafiz("2026-06-01"), other = await hafiz("2026-06-01");
    const boss = await staff("MANAGER"), sup = await staff("SUPERVISOR"), admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
    await prisma.muddakirSupervision.create({ data: { supervisorId: sup.id, studentId: mine.id } });
    await prisma.muddakirSupervision.create({ data: { supervisorId: sup.id, studentId: other.id, endedAt: NOW } });
    const call = async (u: { id: string }, id?: string) => {
      const user = await prisma.user.update({ where: { id: u.id }, data: { authId: `follow-${u.id}` } });
      const req = new Request("http://t/x", { headers: { authorization: `Bearer ${await mintJwt(user.authId!)}` } });
      return id ? journeyGET(req, { params: Promise.resolve({ id }) }) : listGET(req);
    };
    const ids = async (u: { id: string }) => ((await (await call(u)).json()) as { hafiz: { studentId: string }[] }).hafiz.map((x) => x.studentId).sort();
    for (const u of [boss, admin]) expect(await ids(u)).toEqual([mine.id, other.id].sort());
    expect(await ids(sup)).toEqual([mine.id]);
    expect(((await (await call(sup, mine.id)).json()) as { report: boolean }).report).toBe(false);
    expect((await call(sup, other.id)).status).toBe(403);
    for (const u of [await staff("ADMIN"), await staff("EXAMINER"), await createUser(prisma, { roles: [Role.TEACHER] }), { id: mine.userId }]) {
      expect((await call(u)).status).toBe(403);
      expect((await call(u, mine.id)).status).toBe(403);
    }
  });

  it("المسيرة: من التحاقه، والأوجه المحفوظة بعده، والمراجعة، واليوم القرآنيّ بلا ما اعتذر عنه", async () => {
    const h = await hafiz("2026-06-01"), boss = await staff("MANAGER");
    const face = (page: number, on: string | null, x: object = {}) => prisma.muddakirFace.create({ data: { studentId: h.id, page, state: MuddakirFaceState.IN_REVIEW, firstMemorizedOn: on ? new Date(on) : null, ...x } });
    await face(1, null); await face(2, "2026-05-01"); await face(3, "2026-06-04", { reviewEnteredOn: new Date("2026-06-04") });
    await ingestEvents({ actorUserId: h.userId, events: [ev("REVIEW_DONE", "2026-06-05")] }, prisma, new Date(at("2026-06-05")));
    const day = async (on: string, x: (dayId: string) => Promise<unknown>) => { const d = await prisma.quranDay.create({ data: { openedBy: "m", openedAt: new Date(at(on)), closedAt: new Date(at(on)) } }); await x(d.id); };
    await day("2026-06-02", (dayId) => prisma.quranDayAttendance.create({ data: { dayId, studentId: h.id, status: "PRESENT", markedBy: "m" } }));
    await day("2026-06-04", (dayId) => prisma.quranDaySuspension.create({ data: { dayId, studentId: h.id, suspendedBy: "m", suspendedAt: new Date(at("2026-06-04")), decision: "ATTENDED", decidedAt: new Date(at("2026-06-04")) } }));
    await day("2026-06-06", (dayId) => prisma.quranDayApology.create({ data: { dayId, studentId: h.id, reason: "سفر", submittedBy: "m", status: "ACCEPTED" } }));

    const j = await getHafizJourney(boss, h.id, prisma, NOW);
    expect(j).toMatchObject({ joined: "2026-06-01", today: "2026-06-10", report: true, memorizing: true, learned: ["2026-06-04"] });
    expect(j.marks).toHaveLength(10);
    expect(j.review[5]).toBe("D"); // ٠٥
    expect(j.quranDays).toEqual([{ on: "2026-06-04", attended: false, juz: 0, errors: 0, level: null }, { on: "2026-06-02", attended: true, juz: 0, errors: 0, level: null }]);
    expect(j.limits).toEqual({ excellent: 2, pass: 10 });
    expect(JSON.stringify(j)).not.toContain("سفر");
  });
});
