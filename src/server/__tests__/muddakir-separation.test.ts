import fs from "node:fs";
import path from "node:path";

import { ApprovalKind, AttendanceStatus, NoteCategory, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as approvalsGET } from "@/app/api/approvals/route";
import { GET as circlesGET } from "@/app/api/attendance/circles/route";
import { GET as periodGET } from "@/app/api/attendance/period/route";
import { GET as placementGET } from "@/app/api/placement/route";
import { GET as rosterGET, POST as rosterPOST } from "@/app/api/circles/[id]/attendance/route";
import { GET as studentsGET } from "@/app/api/admin/students/route";
import { GET as journeyGET } from "@/app/api/student-journey/route";
import { getAdminHome } from "../admin-home";
import { getAnalyticsOverview } from "../analytics-overview";
import { listAppointableStudents } from "../arif";
import { listCircles } from "../circles";
import { listCircleStudents } from "../daily-session";
import { getActiveStudentsInCircles } from "../dashboard";
import { getHasadOverview } from "../hasad-overview";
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
  const get = async (handler: (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>, query: string, id = "") => {
    const res = await handler(new Request(`http://t/x${query}`, { headers }), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
    return res.text();
  };
  const post = (body: object, query = "") => rosterPOST(new Request(`http://t/x${query}`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id: circle.id }) });
  return { circle, onlyHafiz, circlesSide: [boy, loose], hafiz: [seated, free, alone], boy, loose, seated, free, alone, manager, get, post };
}
const has = (text: string, ids: string[]) => ids.filter((id) => text.includes(id)).sort();

describe("كلّ قائمةٍ بطلاب جانبها وحدهم", () => {
  it("القائمة والتقارير", async () => {
    const s = await seed(), all = [...s.circlesSide, ...s.hafiz];
    expect(has(await s.get(studentsGET, "?mode=circles"), all)).toEqual([...s.circlesSide].sort());
    expect(has(await s.get(studentsGET, "?mode=muddakir"), all)).toEqual([...s.hafiz].sort());
    expect(has(await s.get(journeyGET, ""), all)).toEqual([s.boy]);
    expect(has(await s.get(journeyGET, "?mode=muddakir"), all)).toEqual([...s.hafiz].sort());
  });

  it("التسكين: من ليست له حلقة، كلٌّ في جانبه", async () => {
    const s = await seed(), all = [...s.circlesSide, ...s.hafiz];
    expect(has(JSON.stringify(JSON.parse(await s.get(placementGET, "")).waiting), all)).toEqual([s.loose]);
    expect(has(JSON.stringify(JSON.parse(await s.get(placementGET, "?mode=muddakir")).waiting), all)).toEqual([s.free]);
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
    expect(has(await s.get(rosterGET, `?date=${DAY}&mode=muddakir`, s.circle.id), all)).toEqual([s.seated]);
    expect(has(await s.get(circlesGET, ""), circles)).toEqual([s.circle.id]);
    expect(has(await s.get(circlesGET, "?mode=muddakir"), circles)).toEqual([...circles].sort());
    expect(has(await s.get(periodGET, `?circle=${s.circle.id}&period=week`), all)).toEqual([s.boy]);
    expect(has(await s.get(periodGET, `?circle=${s.circle.id}&period=week&mode=muddakir`), all)).toEqual([s.seated]);
  });

  it("رصد الحلقة لا يكتب شيئاً لحافظٍ لم يظهر، ورصد مُدَّكِر لا يمسّ طلاب الحلقة", async () => {
    const s = await seed();
    await openPastAttendanceDays(); // ليلة السبت بتوقيت مكّة يكون الخميس قد قُفل
    const at = async () => (await prisma.attendance.findMany({ select: { studentId: true, status: true } })).sort((a, b) => a.studentId.localeCompare(b.studentId));
    const today = new Date();
    while ([5, 6].includes(today.getUTCDay())) today.setUTCDate(today.getUTCDate() - 1);
    const date = today.toISOString().slice(0, 10);
    expect((await s.post({ date, exceptions: [{ studentId: s.boy, status: "PRESENT" }] })).status).toBeLessThan(300);
    expect(await at()).toEqual([{ studentId: s.boy, status: AttendanceStatus.PRESENT }]);
    expect((await s.post({ date, exceptions: [{ studentId: s.seated, status: "LATE" }] }, "?mode=muddakir")).status).toBeLessThan(300);
    expect(await at()).toEqual([{ studentId: s.boy, status: AttendanceStatus.PRESENT }, { studentId: s.seated, status: AttendanceStatus.LATE }].sort((a, b) => a.studentId.localeCompare(b.studentId)));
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
    for (const mode of ["", "?mode=muddakir"]) for (const h of [studentsGET, journeyGET, placementGET, approvalsGET, circlesGET]) await s.get(h, mode);
    expect(JSON.stringify(await prisma.enrollment.findMany({ orderBy: { id: "asc" } }))).toBe(before);
  });
});

describe("الحارس: كلّ صفحةٍ مشتركة تطلب جانبها", () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), "src", f), "utf8");
  it("نظائر مُدَّكِر تعيد استعمال صفحة الحلقات بلا نسخة", () => {
    for (const p of ["students", "placement", "approvals", "attendance", "attendance/period", "attendance/review", "journey"]) expect(read(`app/admin/muddakir/${p}/page.tsx`)).toMatch(/export \{ default \} from/);
  });
  it("كلّ مسارٍ يقرأ الجانب", () => {
    for (const r of ["approvals", "attendance/circles", "attendance/period", "attendance/review", "circles/[id]/attendance", "placement", "student-journey"]) expect(read(`app/api/${r}/route.ts`), r).toContain("modeOf(req)");
    expect(read("app/api/admin/students/route.ts")).toContain("ADMIN_MODES");
  });
  it("القوائم والأعداد تمرّ بالقاعدة الواحدة", () => {
    for (const f of ["students", "student-journey", "attendance", "circle-period", "circle-placement", "pending", "dashboard", "admin-home", "report-daily", "analytics-overview", "circles", "circles-comparison", "hasad-overview", "summary", "upload-log", "nav-counts", "absence-review", "arif", "weakness-map", "daily-session"])
      expect(read(`server/${f}.ts`), f).toMatch(/from "\.\/admin-modes"/);
  });
});
