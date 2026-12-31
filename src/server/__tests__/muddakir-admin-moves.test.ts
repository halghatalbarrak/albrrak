import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as deputiesGet, POST as deputiesPost, DELETE as deputiesDelete } from "@/app/api/muddakir/deputies/route";
import { GET as hafizGet, POST as hafizPost } from "@/app/api/muddakir/route";
import { GET as meetGet, POST as meetPost } from "@/app/api/muddakir/supervisor/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { assignSupervisor, enrollInMuddakir } from "../muddakir-enrollment";
import { myNotices } from "../muddakir-notice";
import { muddakirCaps } from "../muddakir-staff";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

type Handler = (r: Request) => Promise<Response>;
const today = makkahDayDate(new Date());

async function scaffold() {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  await prisma.setting.createMany({ data: Object.entries({ tracks: [1, 2, 3], ribatWindowDays: { "1": 20, "2": 15, "3": 10 }, meetingDay: "WEDNESDAY", maxHafizPerSupervisor: 1, reviewCycleDays: 7 }).map(([key, value]) => ({ scope: "PROGRAM" as const, scopeId: mud.id, key, value })) });
  const person = async (authId: string, roles: Role[], staff?: MuddakirStaffRole) => {
    const u = await createUser(prisma, { roles, authId });
    if (staff) await prisma.muddakirStaff.create({ data: { userId: u.id, role: staff, assignedBy: "x" } });
    return { id: u.id, name: u.nameAsInId, call: async (fn: Handler, method = "GET", body?: object, q = "") => {
      const res = await fn(new Request(`http://localhost/api/x${q}`, { method, headers: { authorization: `Bearer ${await mintJwt(authId)}` }, body: body && JSON.stringify(body) }));
      return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> };
    } };
  };
  const [platform, manager, admin, a, b] = [
    await person("am-p", [Role.CIRCLE_MANAGER]), await person("am-m", [], "MANAGER"), await person("am-d", [], "ADMIN"), await person("am-a", [Role.ARIF]), await person("am-b", [], "SUPERVISOR"),
  ];
  const hafiz = async (supervisorId?: string) => {
    const { student, user } = await createStudent(prisma);
    await enrollInMuddakir({ studentId: student.id, actorId: platform.id });
    if (supervisorId) await assignSupervisor({ studentId: student.id, supervisorId, actorId: platform.id });
    return { id: student.id, name: user.nameAsInId };
  };
  return { platform, manager, admin, a, b, h: await hafiz(a.id), other: await hafiz(), hafiz };
}
const holder = async (studentId: string) => (await prisma.muddakirSupervision.findFirst({ where: { studentId, endedAt: null } }))?.supervisorId ?? null;

describe("إداريّ مُدَّكِر: النقل", () => {
  it("مباشرةً بلا طلب، بحدّ المشرف، ويصل المدير إشعارٌ باسمه", async () => {
    const s = await scaffold();
    expect((await s.admin.call(hafizGet)).body).toMatchObject({ canManage: false, canMove: true });
    expect(await s.admin.call(hafizPost, "POST", { action: "assign", studentId: s.h.id, supervisorId: s.b.id })).toMatchObject({ status: 201, body: { executed: true } });
    expect(await holder(s.h.id)).toBe(s.b.id);
    expect(await prisma.muddakirAdminRequest.count()).toBe(0);
    expect(await myNotices(s.manager.id)).toMatchObject([{ kind: "HAFIZ_MOVED", name: s.h.name, by: s.admin.name, from: s.a.name, to: s.b.name }]);
    expect(await myNotices(s.platform.id)).toEqual([]);
    const full = await s.hafiz(s.a.id);
    expect((await s.admin.call(hafizPost, "POST", { action: "assign", studentId: full.id, supervisorId: s.b.id })).status).toBe(400);
    expect(await holder(full.id)).toBe(s.a.id);
  });

  it("ومن لا مشرف له فبطلب، والإلحاق والتعليق كما كانا", async () => {
    const s = await scaffold();
    expect((await s.admin.call(hafizPost, "POST", { action: "assign", studentId: s.other.id, supervisorId: s.b.id })).body).toMatchObject({ executed: false });
    expect(await holder(s.other.id)).toBeNull();
    expect((await s.admin.call(hafizPost, "POST", { action: "pause", studentId: s.h.id, reason: "سفر" })).status).toBe(403);
    expect((await s.b.call(hafizPost, "POST", { action: "assign", studentId: s.h.id, supervisorId: s.b.id })).status).toBe(403);
  });
});

describe("إداريّ مُدَّكِر: الإنابة", () => {
  it("ليومٍ واحد ولو إلى نفسه، ويُنهيها، ويُشعَر المدير بهما", async () => {
    const s = await scaffold();
    expect((await s.admin.call(deputiesGet)).status).toBe(200);
    const made = await s.admin.call(deputiesPost, "POST", { absentId: s.a.id, startsOn: today, endsOn: today, items: [{ studentId: s.h.id, deputyId: s.admin.id }] });
    expect(made.status).toBe(200);
    expect((await s.admin.call(meetGet)).body).toMatchObject({ hafiz: [{ studentId: s.h.id, deputy: { name: s.a.name } }] });
    expect((await s.admin.call(meetPost, "POST", { action: "attend", studentId: s.h.id, status: "PRESENT" })).status).toBe(200);
    expect((await s.admin.call(deputiesDelete, "DELETE", { id: made.body.id })).status).toBe(200);
    expect((await s.admin.call(meetGet)).body).toMatchObject({ hafiz: [] });
    expect((await myNotices(s.manager.id)).map((n) => [n.kind, n.by, n.from, n.count]).sort()).toEqual([["DEPUTY_ENDED", s.admin.name, s.a.name, 1], ["DEPUTY_SET", s.admin.name, s.a.name, 1]]);
    expect((await s.a.call(deputiesGet)).status).toBe(403);
  });
});

describe("إداريّ مُدَّكِر: حفّاظه", () => {
  it("بلا حدّ ولا دور مشرف: التسميع والخطأ والحضور والتأكيد باسمه، وليس له غيرها ولا غيرهم", async () => {
    const s = await scaffold();
    const second = await s.hafiz();
    await assignSupervisor({ studentId: second.id, supervisorId: s.admin.id, actorId: s.manager.id }); // المدير يسند إليه
    expect(await myNotices(s.manager.id)).toEqual([]);
    expect((await s.admin.call(hafizPost, "POST", { action: "assign", studentId: s.h.id, supervisorId: s.admin.id })).status).toBe(201); // وينقل إلى نفسه، والحدّ 1
    expect(await muddakirCaps(prisma, { id: s.admin.id, roles: [] })).toMatchObject({ supervise: false, meet: true, staffRoles: ["ADMIN"] });
    expect(((await s.admin.call(meetGet)).body as { hafiz: { studentId: string }[] }).hafiz.map((h) => h.studentId).sort()).toEqual([s.h.id, second.id].sort());

    await prisma.mushafLine.create({ data: { page: 5, lineNo: 3, startSurah: 2, startAyah: 1, endSurah: 2, endAyah: 2 } });
    await prisma.muddakirFace.create({ data: { studentId: s.h.id, page: 5, state: "IN_RIBAT", firstMemorizedOn: new Date(`${today}T00:00:00Z`) } });
    const act = (action: string, more: object = {}, studentId = s.h.id) => s.admin.call(meetPost, "POST", { action, studentId, ...more });
    for (const r of [await act("markHeard", { page: 5 }), await act("recordError", { page: 5, lineNo: 3 }), await act("attend", { status: "PRESENT" }), await act("confirmWeek")]) expect(r.status).toBe(200);
    expect(await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: s.h.id, page: 5 } })).toMatchObject({ heardById: s.admin.id });
    expect(await prisma.muddakirWeek.findFirstOrThrow({ where: { studentId: s.h.id } })).toMatchObject({ confirmedById: s.admin.id });
    const detail = (await s.admin.call(meetGet, "GET", undefined, `?studentId=${s.h.id}`)).body as { limited: boolean; log: { by: string }[] };
    expect(detail.limited).toBe(true);
    expect(new Set(detail.log.map((x) => x.by))).toEqual(new Set([s.admin.name]));

    for (const [action, more] of [["setReviewCycle", { days: 3 }], ["setMode", { mode: "REVIEW_ONLY" }], ["raiseDegree", {}], ["approveTathbit", {}]] as const) expect((await act(action, more)).status).toBe(403);
    expect((await act("attend", { status: "PRESENT" }, s.other.id)).status).toBe(403);
  });
});
