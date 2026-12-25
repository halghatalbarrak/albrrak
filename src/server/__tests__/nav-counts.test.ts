import { ApplicationStatus, ApprovalKind, MarketItemApproval, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as countsGET } from "@/app/api/nav-counts/route";
import { GET as approvalsGET } from "@/app/api/approvals/route";
import { GET as applicationsGET } from "@/app/api/applications/route";
import { GET as circlesGET } from "@/app/api/admin/circles/route";
import { GET as muddakirGET } from "@/app/api/muddakir/route";
import { GET as studentsGET } from "@/app/api/admin/students/route";
import { GET as usersGET } from "@/app/api/admin/users/route";
import { navSections } from "@/components/ui/nav";
import type { AdminMode } from "@/lib/admin-mode";
import { submitApplication } from "../application";
import { COUNTED_TABS, type TabCount } from "../nav-counts";
import { mintJwt } from "../testing/auth";
import { buildApplicationInput, createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

let seq = 0;
async function login(roles: Role[], staff: ("MANAGER" | "ADMIN" | "SUPERVISOR")[] = []) {
  const authId = `counts-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  for (const role of staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role, assignedBy: user.id } });
  const headers = { authorization: `Bearer ${await mintJwt(authId)}` };
  const call = async <T,>(handler: (r: Request) => Promise<Response>, url = "http://t/x"): Promise<T> => {
    const res = await handler(new Request(url, { headers }));
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  };
  const counts = async (path: string, mode?: AdminMode) =>
    (await call<{ counts: Record<string, TabCount> }>(countsGET, `http://t/api/nav-counts?path=${path}${mode ? `&mode=${mode}` : ""}`)).counts;
  return { user, call, counts };
}

/** ثلاثة: طالب حلقة، وحافظٌ بلا حلقة، وحافظٌ له حلقة. ومعلَّقاتٌ بينها ما حُسم. */
async function seed() {
  const [maraqi, muddakir] = [await createProgram(prisma, ProgramKey.MARAQI), await createProgram(prisma, ProgramKey.MUDDAKIR)];
  const circle = await createCircle(prisma), other = await createCircle(prisma);
  const students: { id: string }[] = [];
  for (const [circleId, programId] of [[circle.id, maraqi.id], [null, muddakir.id], [circle.id, muddakir.id]] as const) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId, programId } });
    if (programId === muddakir.id) await prisma.muddakirProfile.create({ data: { studentId: student.id, track: 1 } });
    students.push(student);
  }
  const approve = (kind: ApprovalKind, payload: object, status: "PENDING" | "REJECTED" = "PENDING") =>
    prisma.approval.create({ data: { kind, subjectType: "Student", subjectId: students[0].id, proposedBy: "x", payload, status } });
  await approve(ApprovalKind.ABSENCE_EXCUSE, { date: "2026-05-10", reason: "سفر" });
  await approve(ApprovalKind.ATTENDANCE_UNLOCK, { circleId: circle.id, date: "2026-05-10", reason: "نسيان" });
  await approve(ApprovalKind.ATTENDANCE_UNLOCK, { circleId: circle.id, date: "2026-05-11", reason: "نسيان" }, "REJECTED");
  await submitApplication(await buildApplicationInput(prisma, { nationalId: "1011111111", guardianPhone: "0555000001" }), prisma);
  const rejected = await submitApplication(await buildApplicationInput(prisma, { nationalId: "1022222222", guardianPhone: "0555000001" }), prisma);
  await prisma.application.update({ where: { id: rejected.id }, data: { status: ApplicationStatus.REJECTED } });
  await prisma.marketItem.create({ data: { nameAr: "قلم", pricePoints: 5 } });
  await prisma.marketItem.create({ data: { nameAr: "هدية", pricePoints: 5, proposedPricePoints: 5, approvalStatus: MarketItemApproval.PENDING } });
  return { circle, other, students };
}

describe("عدد كلّ تبويب = ما تعرضه صفحته", () => {
  it.each([Role.SUPER_ADMIN, Role.CIRCLE_MANAGER])("%s: القوائم بعددها، والطلبات بالمنتظر وحده", async (role) => {
    await seed();
    const { call, counts } = await login([role]);
    const c = await counts("/admin/students", "circles");
    const { students } = await call<{ students: { program: string | null; circle: string | null }[] }>(studentsGET, "http://t/x?mode=circles");
    expect(c["/admin/students"]).toEqual({ n: students.length });
    expect(students.map((s) => s.program)).toEqual(["MARAQI"]);
    expect(c["/admin/enrollment"]).toEqual({ n: students.length });
    expect(c["/admin/applications"]).toEqual({ pending: (await call<{ applications: unknown[] }>(applicationsGET)).applications.length });
    const a = await call<{ transitions: unknown[]; graduations: unknown[]; others: unknown[] }>(approvalsGET);
    expect(c["/admin/approvals"]).toEqual({ pending: a.transitions.length + a.graduations.length + a.others.length });
    expect(c["/admin/approvals"]).toEqual({ pending: 2 });
    // الإضافة والاستيراد بلا عدد.
    expect(c).not.toHaveProperty("/admin/students/new");
    expect(c).not.toHaveProperty("/admin/students/import");

    const circles = await counts("/admin/circles", "circles");
    expect(circles["/admin/circles"]).toEqual({ n: (await call<{ circles: unknown[] }>(circlesGET)).circles.length });
    expect(circles["/admin/attendance-lock"]).toEqual({ pending: 1 });
    expect((await counts("/admin/market", "circles"))["/admin/market"]).toEqual({ n: 1, pending: 1 });
  });

  it("الوضع يغيّر العدد: سجلّات مُدَّكِر حفّاظُه وحدهم", async () => {
    await seed();
    const { call, counts } = await login([Role.SUPER_ADMIN]);
    const c = await counts("/admin/muddakir/students", "muddakir");
    expect(c["/admin/muddakir/students"]).toEqual({ n: 2 });
    expect(c).not.toHaveProperty("/admin/students");
    // «الحفّاظ» في مجموعة تبويبات البرنامج.
    expect((await counts("/admin/muddakir", "muddakir"))["/admin/muddakir"]).toEqual({ n: (await call<{ hafiz: unknown[] }>(muddakirGET)).hafiz.length });
    expect(c).not.toHaveProperty("/admin/applications");
    expect(c).not.toHaveProperty("/admin/muddakir/add-hafiz");
    expect((await counts("/admin/users"))["/admin/users"]).toEqual({ n: (await prisma.user.count({ where: { deletedAt: null } })) });
    expect((await login([Role.TECH_ADMIN]).then((x) => x.call<{ users: unknown[] }>(usersGET))).users.length).toBeGreaterThan(3);
  });

  it("المعلّم: حلقاته وحدها، ولا عدد لما ليس في قائمته", async () => {
    const { circle } = await seed();
    const { user, counts } = await login([Role.TEACHER]);
    await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: user.id } });
    const c = await counts("/admin/attendance");
    expect(c["/admin/attendance"]).toEqual({ n: 1 });
    expect(c).not.toHaveProperty("/admin/attendance-lock");
    expect((await counts("/admin/report"))["/admin/report"]).toEqual({ n: 1 });
    expect((await counts("/admin/muddakir/journey", "muddakir"))["/admin/muddakir/journey"]).toEqual({ n: 1 });
    expect(await counts("/admin/students")).toEqual({}); // صفحةٌ ليست له
    expect(await counts("/admin/users")).toEqual({});
  });

  it("مُدَّكِر: المشرف حفّاظه وحدهم، والإداريّ طلباته وحدها، ومدير البرنامج الكلّ", async () => {
    const { students } = await seed();
    const supervisor = await login([], ["SUPERVISOR"]), admin = await login([], ["ADMIN"]), manager = await login([], ["MANAGER"]);
    await prisma.muddakirSupervision.create({ data: { studentId: students[1].id, supervisorId: supervisor.user.id } });
    for (const requestedBy of [admin.user.id, "غيره"]) await prisma.muddakirAdminRequest.create({ data: { type: "SET_MODE", payload: {}, requestedBy } });
    await prisma.muddakirAdminRequest.create({ data: { type: "SET_MODE", payload: {}, requestedBy: admin.user.id, status: "APPROVED" } });

    expect(await supervisor.counts("/admin/muddakir")).toEqual({ "/admin/muddakir": { n: 1 }, "/muddakir/supervisor": { n: 1 }, "/admin/muddakir/quran-day": { n: 0 }, "/admin/gamification": { n: 1 } });
    expect((await admin.counts("/admin/muddakir"))["/admin/muddakir/requests"]).toEqual({ pending: 1 });
    expect((await admin.counts("/admin/muddakir"))["/admin/muddakir"]).toEqual({ n: 2 });
    const m = await manager.counts("/admin/muddakir");
    expect(m["/admin/muddakir/requests"]).toEqual({ pending: 2 });
    expect(m["/admin/muddakir/staff"]).toEqual({ n: 3 });
    expect(m).not.toHaveProperty("/admin/muddakir/supervisors"); // لإدارة المنصّة
  });

  it("غياب اليوم القرآنيّ: البتّ لإدارة المنصّة، وتحديد اليوم التعويضيّ لمدير البرنامج أيضاً", async () => {
    const { students } = await seed();
    await prisma.quranDayApology.create({ data: { studentId: students[1].id, reason: "سفر", submittedBy: "x" } });
    const path = "/admin/muddakir/absence";
    expect((await (await login([Role.SUPER_ADMIN])).counts(path, "muddakir"))[path]).toEqual({ pending: 1 });
    expect((await (await login([], ["MANAGER"])).counts(path))[path]).toEqual({ pending: 0 });
  });

  it("العدد يتغيّر بعد البتّ", async () => {
    await seed();
    const { counts } = await login([Role.SUPER_ADMIN]);
    await prisma.approval.updateMany({ data: { status: "APPROVED" } });
    expect((await counts("/admin/approvals", "circles"))["/admin/approvals"]).toEqual({ pending: 0 });
  });

  it("بلا دخولٍ ⟵ 401", async () => {
    expect((await countsGET(new Request("http://t/api/nav-counts?path=/admin/students"))).status).toBe(401);
  });

  it("كلّ تبويبٍ له عدد، إلّا ما لا قائمة فيه", () => {
    const NO_LIST = [
      "/admin/students/new", "/admin/students/import", "/admin/muddakir/add-hafiz", "/admin/muddakir/import", // إضافةٌ واستيراد
      "/admin/analytics", "/admin/muddakir/tathbit", "/admin/muddakir/tilawa", "/admin/brand-images", "/bidder", "/me", "/me/journey", // لوحاتٌ وإعدادات، والبيدر لكلّ طالبٍ وحده
    ];
    const all = new Set((["circles", "muddakir", undefined] as const).flatMap((mode) =>
      [[["SUPER_ADMIN", "TECH_ADMIN", "GUARDIAN", "STUDENT", "TEACHER"], []], [["ARIF"], []], [[], ["MANAGER"]], [[], ["ADMIN"]]].flatMap(([roles, staff]) =>
        navSections(roles, staff, { mode }).flatMap((s) => s.items.flatMap((i) => i.tabs?.map((t) => t.href) ?? [])))));
    expect([...all].filter((h) => !COUNTED_TABS.includes(h)).sort()).toEqual([...NO_LIST].sort());
  });
});
