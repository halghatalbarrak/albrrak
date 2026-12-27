import fs from "node:fs";
import path from "node:path";

import { ApprovalKind, AttendanceStatus, NoteCategory, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as approvalsGET } from "@/app/api/approvals/route";
import { GET as circlesGET } from "@/app/api/attendance/circles/route";
import { GET as periodGET } from "@/app/api/attendance/period/route";
import { GET as placementGET } from "@/app/api/placement/route";
import { GET as rosterGET, POST as rosterPOST } from "@/app/api/circles/[id]/attendance/route";
import { GET as reviewGET } from "@/app/api/attendance/review/route";
import { GET as studentsGET } from "@/app/api/admin/students/route";
import { GET as journeyGET } from "@/app/api/student-journey/route";
import { getAdminHome } from "../admin-home";
import { getAnalyticsOverview } from "../analytics-overview";
import { listAppointableStudents } from "../arif";
import { listCircles } from "../circles";
import { listCircleStudents } from "../daily-session";
import { getActiveStudentsInCircles } from "../dashboard";
import { markStudentAttendance } from "../attendance";
import { placeInCircle } from "../circle-placement";
import { rankCircle } from "../display/ranking";
import { listGrantableStudents } from "../economy";
import { transferStudent } from "../enrollment";
import { generateWeeklyMessages } from "../guardian-messages";
import { getHasadOverview } from "../hasad-overview";
import { searchAll } from "../search";
import { canReadStudent } from "../student-access";
import { getSummary } from "../summary";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { openPastAttendanceDays, prisma, resetDb } from "../testing/helpers";

// طلاب مُدَّكِر منفصلون عن الحلقات: كلّ قائمةٍ وعددٍ في جانبه (قرار المدير، ديسمبر ٢٠٢٦).

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = "2026-05-13"; // الأربعاء
let seq = 0;

async function seed() {
  const maraqi = await createProgram(prisma, ProgramKey.MARAQI), muddakir = await createProgram(prisma, ProgramKey.MUDDAKIR);
  const circle = await createCircle(prisma), onlyHafiz = await createCircle(prisma);
  const add = async (programId: string | null, circleId: string | null) => {
    const { student } = await createStudent(prisma);
    await prisma.student.update({ where: { id: student.id }, data: { state: "IN_MARAQI" } });
    if (programId) await prisma.enrollment.create({ data: { studentId: student.id, circleId, programId } });
    return student.id;
  };
  const boy = await add(maraqi.id, circle.id), loose = await add(null, null);
  const seated = await add(muddakir.id, circle.id), free = await add(muddakir.id, null), alone = await add(muddakir.id, onlyHafiz.id);
  const authId = `sep-${++seq}`;
  const manager = await createUser(prisma, { roles: [Role.SUPER_ADMIN], authId });
  const headers = { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" };
  const call = (handler: (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>, query: string, id = "") => handler(new Request(`http://t/x${query}`, { headers }), { params: Promise.resolve({ id }) });
  const get = async (handler: Parameters<typeof call>[0], query: string, id = "") => {
    const res = await call(handler, query, id);
    expect(res.status).toBe(200);
    return res.text();
  };
  const post = (body: object, query = "") => rosterPOST(new Request(`http://t/x${query}`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id: circle.id }) });
  return { circle, onlyHafiz, circlesSide: [boy, loose], hafiz: [seated, free, alone], boy, loose, seated, free, alone, manager, call, get, post };
}
const has = (text: string, ids: string[]) => ids.filter((id) => text.includes(id)).sort();

describe("كلّ قائمةٍ بطلاب جانبها وحدهم", () => {
  it("القائمة والتقارير", async () => {
    const s = await seed(), all = [...s.circlesSide, ...s.hafiz];
    expect(has(await s.get(studentsGET, "?mode=circles"), all)).toEqual([...s.circlesSide].sort());
    expect(has(await s.get(studentsGET, "?mode=muddakir"), all)).toEqual([...s.hafiz].sort());
    expect(has(await s.get(journeyGET, ""), all)).toEqual([s.boy]);
  });

  it("التسكين: من ليست له حلقة من طلاب الحلقات، ولا حافظ فيه", async () => {
    const s = await seed();
    const board = await s.get(placementGET, "");
    expect(has(JSON.stringify(JSON.parse(board).waiting), s.circlesSide)).toEqual([s.loose]);
    expect(has(board, s.hafiz)).toEqual([]);
  });

  it("صفحات الحلقات لا تُفتح لمُدَّكِر: الخادم يردّ ٤٠٣", async () => {
    const s = await seed();
    for (const [h, q, id] of [[placementGET, "", ""], [journeyGET, "", ""], [circlesGET, "", ""], [periodGET, "&period=week", ""], [reviewGET, "", ""], [rosterGET, `&date=${DAY}`, s.circle.id]] as const)
      expect((await s.call(h, `?mode=muddakir${q}`, id)).status).toBe(403);
    expect((await s.post({ date: DAY, exceptions: [] }, "?mode=muddakir")).status).toBe(403);
    expect(await prisma.attendance.count()).toBe(0);
  });

  it("بيانات الحفّاظ: المشرف مكان الحلقة ولو كانت في القيد، ولا «بانتظار التسكين»", async () => {
    const s = await seed();
    const supervisor = await createUser(prisma, { roles: [Role.ARIF] });
    await prisma.muddakirSupervision.create({ data: { studentId: s.seated, supervisorId: supervisor.id } });
    const rows = (JSON.parse(await s.get(studentsGET, "?mode=muddakir")) as { students: { id: string; circle: string | null; supervisor: string | null; needsPlacement: boolean }[] }).students;
    expect(rows.every((r) => r.circle === null && !r.needsPlacement)).toBe(true);
    expect(rows.find((r) => r.id === s.seated)!.supervisor).toBe(supervisor.nameAsInId);
    expect(rows.find((r) => r.id === s.free)!.supervisor).toBeNull();
  });

  it("معلّم الحلقة لا يرى الحافظ ولو بقيت حلقته في قيده، ولا يرصده ولا يمنحه", async () => {
    const s = await seed();
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.circleTeacher.create({ data: { circleId: s.circle.id, teacherId: teacher.id } });
    const name = async (id: string) => (await prisma.student.findUniqueOrThrow({ where: { id }, select: { user: { select: { nameAsInId: true } } } })).user.nameAsInId;
    expect((await searchAll(await name(s.seated), { id: teacher.id, roles: [Role.TEACHER] }, prisma)).students.filter((x) => x.href.includes(s.seated))).toEqual([]);
    expect((await listGrantableStudents(teacher.id, prisma)).map((x) => x.studentId)).toEqual([s.boy]);
    expect(await canReadStudent({ id: teacher.id, roles: [Role.TEACHER] }, s.seated, [], prisma)).toBe(false);
    expect(await canReadStudent({ id: teacher.id, roles: [Role.TEACHER] }, s.boy, [], prisma)).toBe(true);
    await expect(markStudentAttendance({ circleId: s.circle.id, studentId: s.seated, status: "PRESENT", date: DAY, recorderId: teacher.id, now: new Date(`${DAY}T15:00:00Z`) }, prisma)).rejects.toMatchObject({ key: "studentNotInThisCircle" });
  });

  it("ترتيب الحلقة وتقرير الأسبوع لأولياء الأمور: بلا حفّاظ", async () => {
    const s = await seed();
    expect((await rankCircle(s.circle.id, prisma)).map((r) => r.studentId)).toEqual([s.boy]);
    await generateWeeklyMessages(new Date("2026-05-10"), prisma);
    expect((await prisma.guardianMessage.findMany({ select: { studentId: true } })).map((m) => m.studentId)).toEqual([s.boy]);
  });

  it("الحافظ لا يُسكَّن ولا يُنقل إلى حلقة", async () => {
    const s = await seed();
    await expect(placeInCircle({ actorId: s.manager.id, studentId: s.free, circleId: s.circle.id }, prisma)).rejects.toMatchObject({ key: "muddakirSeparate" });
    await expect(transferStudent(s.manager.id, s.seated, s.onlyHafiz.id, prisma)).rejects.toMatchObject({ key: "muddakirSeparate" });
  });

  it("الاعتمادات، وفتح يوم الحضور للحلقات", async () => {
    const s = await seed();
    const ask = (kind: ApprovalKind, subjectId: string, payload: object) => prisma.approval.create({ data: { kind, subjectType: "Student", subjectId, proposedBy: "x", payload: payload as never } });
    const mine = await ask(ApprovalKind.ABSENCE_EXCUSE, s.boy, { date: DAY, reason: "سفر" }), theirs = await ask(ApprovalKind.ABSENCE_EXCUSE, s.seated, { date: DAY, reason: "سفر" });
    const unlock = await ask(ApprovalKind.ATTENDANCE_UNLOCK, "x", { circleId: s.circle.id, date: DAY, reason: "نسيان" });
    const ids = [mine.id, theirs.id, unlock.id];
    expect(has(await s.get(approvalsGET, ""), ids)).toEqual([mine.id, unlock.id].sort());
    expect(has(await s.get(approvalsGET, "?mode=muddakir"), ids)).toEqual([theirs.id]);
  });

  it("الحضور: القائمة والاستعراض والحلقات", async () => {
    const s = await seed(), all = [...s.circlesSide, ...s.hafiz], circles = [s.circle.id, s.onlyHafiz.id];
    expect(has(await s.get(rosterGET, `?date=${DAY}`, s.circle.id), all)).toEqual([s.boy]);
    expect(has(await s.get(circlesGET, ""), circles)).toEqual([s.circle.id]);
    expect(has(await s.get(periodGET, `?circle=${s.circle.id}&period=week`), all)).toEqual([s.boy]);
  });

  it("رصد الحلقة لا يكتب شيئاً لحافظ، ولو ذُكر باسمه", async () => {
    const s = await seed();
    await openPastAttendanceDays(); // ليلة السبت بتوقيت مكّة يكون الخميس قد قُفل
    const at = async () => (await prisma.attendance.findMany({ select: { studentId: true, status: true } })).sort((a, b) => a.studentId.localeCompare(b.studentId));
    const today = new Date();
    while ([5, 6].includes(today.getUTCDay())) today.setUTCDate(today.getUTCDate() - 1);
    const date = today.toISOString().slice(0, 10);
    expect((await s.post({ date, exceptions: [{ studentId: s.boy, status: "PRESENT" }] })).status).toBeLessThan(300);
    expect(await at()).toEqual([{ studentId: s.boy, status: AttendanceStatus.PRESENT }]);
    expect((await s.post({ date, exceptions: [{ studentId: s.seated, status: "LATE" }] })).status).toBe(400);
    expect(await at()).toEqual([{ studentId: s.boy, status: AttendanceStatus.PRESENT }]);
  });

  it("الأعداد والرئيسيّة والتحليلات والحصاد والعرفاء: بلا حافظٍ ولو كانت له حلقة", async () => {
    const s = await seed(), actor = { id: s.manager.id, roles: [Role.SUPER_ADMIN] };
    await prisma.studentNote.create({ data: { studentId: s.seated, circleId: s.circle.id, authorId: s.manager.id, category: NoteCategory.OTHER, body: "ملاحظة" } });
    const home = await getAdminHome(actor, new Date(), prisma);
    expect(home.kpis.students).toBe(1);
    expect((await getSummary(actor, prisma)).cards.find((c) => c.key === "students")!.value).toBe("2"); // الطالب، ومن لم يُسكَّن بعد
    const texts = [home, await getAnalyticsOverview(actor.roles, actor.id, "week", new Date(), prisma), await getHasadOverview(actor, prisma), await getActiveStudentsInCircles([s.circle.id], prisma),
      await listCircleStudents(s.circle.id, prisma), await listAppointableStudents(s.circle.id, prisma)].map((x) => JSON.stringify(x)).join("\n");
    expect(has(texts, s.hafiz)).toEqual([]);
    expect(JSON.stringify((await listCircles(prisma)).find((c) => c.id === s.circle.id))).not.toContain("MUDDAKIR");
  });

  it("لا يُعدَّل قيدٌ ولا يُحذف", async () => {
    const s = await seed(), before = JSON.stringify(await prisma.enrollment.findMany({ orderBy: { id: "asc" } }));
    for (const h of [studentsGET, journeyGET, placementGET, approvalsGET, circlesGET]) await s.get(h, "");
    for (const h of [studentsGET, approvalsGET]) await s.get(h, "?mode=muddakir");
    expect(JSON.stringify(await prisma.enrollment.findMany({ orderBy: { id: "asc" } }))).toBe(before);
  });
});

describe("الحارس: كلّ صفحةٍ مشتركة تطلب جانبها", () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), "src", f), "utf8");
  it("نظائر مُدَّكِر تعيد استعمال صفحة الحلقات بلا نسخة", () => {
    for (const p of ["students", "approvals"]) expect(read(`app/admin/muddakir/${p}/page.tsx`)).toMatch(/export \{ default \} from/);
    for (const p of ["placement", "attendance", "journey"]) expect(fs.existsSync(path.join(process.cwd(), "src/app/admin/muddakir", p)), p).toBe(false);
  });
  it("كلّ مسارٍ يقرأ الجانب", () => {
    expect(read("app/api/approvals/route.ts")).toContain("modeOf(req)");
    for (const r of ["attendance/circles", "attendance/period", "attendance/review", "circles/[id]/attendance", "placement", "student-journey"]) expect(read(`app/api/${r}/route.ts`), r).toContain("circlesOnly(req)");
    expect(read("app/api/admin/students/route.ts")).toContain("ADMIN_MODES");
  });
  it("القوائم والأعداد تمرّ بالقاعدة الواحدة", () => {
    for (const f of ["students", "student-journey", "attendance", "circle-period", "circle-placement", "pending", "dashboard", "admin-home", "report-daily", "analytics-overview", "circles", "circles-comparison", "hasad-overview", "summary", "upload-log", "nav-counts", "absence-review", "arif", "weakness-map", "daily-session", "search", "economy", "notes", "emergency", "student-access", "event-consent", "guardian-page", "guardian-messages", "leave", "donor-khatm", "attendance-lock"])
      expect(read(`server/${f}.ts`), f).toMatch(/from "\.\/admin-modes"/);
  });
});
