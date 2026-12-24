import { AttendanceStatus, AutoEventType, PointGrantSource, ProgramKey, Role, StudentState } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setTestClassDays } from "@/lib/circle-days";
import { getAdminHome } from "../admin-home";
import { getAnalyticsOverview } from "../analytics-overview";
import { markStudentAttendance, recordSession } from "../attendance";
import { approveAttendanceDay, listUnapprovedDays, unlockAttendanceDay } from "../attendance-lock";
import { assertClassDay, classCalendar } from "../class-days";
import { recordHifz, recordMurajaah, recordTarseekh } from "../daily-session";
import { createPointItem, getBalance } from "../economy";
import { getGuardianChildrenData } from "../guardian-page";
import { renderWeeklyReport } from "../guardian-messages";
import { recordQaidahSession } from "../qaidah-session";
import { deferSession } from "../session-deferral";
import { createGuardianRelation, createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";
import { getUnifiedBoard, recordExtra } from "../unified-session";

// الجمعة والسبت والإجازات ليست أيّام حلقات: لا يُقبل فيها تسجيل، وما سُجّل يُخفى ولا يُحذف.
beforeAll(() => setTestClassDays([]));
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const FRI = "2026-05-08", SAT = "2026-05-09", SUN = "2026-05-10", HOL = "2026-05-12";
const NOW = new Date("2026-05-14T09:00:00Z"); // خميس

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, program.id);
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  const manager = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id, startedAt: d("2026-01-01") } });
  const { student } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id, startedAt: d("2026-01-01") } });
  await prisma.annualHoliday.create({ data: { nameAr: "إجازة تجريبية", startsOn: d(HOL), endsOn: d(HOL), createdBy: manager.id } });
  const absent = (day: string) => prisma.attendance.create({ data: { studentId: student.id, circleId: circle.id, date: d(day), status: AttendanceStatus.ABSENT_UNEXCUSED, recordedBy: teacher.id } });
  return { program, circle, teacher, manager, student, absent };
}

describe("التقويم", () => {
  it("يسمّي سبب الإغلاق وأوّل يوم حلقةٍ بعده، والمدى بلا أيّام الإغلاق", async () => {
    await scaffold();
    const c = await classCalendar(prisma, NOW);
    expect([FRI, SAT, SUN, HOL].map((x) => c.isClassDay(x))).toEqual([false, false, true, false]);
    expect(c.noClass(FRI)).toEqual({ holiday: null, next: SUN });
    expect(c.noClass(HOL)).toEqual({ holiday: "إجازة تجريبية", next: "2026-05-13" });
    expect(c.noClass(SUN)).toBeNull();
    expect(c.dates({ gte: d(FRI), lte: d("2026-05-14") }).notIn).toEqual([d(FRI), d(SAT), d(HOL)]);
    await expect(assertClassDay(HOL, prisma)).rejects.toMatchObject({ key: "notClassDay" });
  });
});

describe("الخادم يرفض التسجيل", () => {
  it.each([["الجمعة", FRI], ["السبت", SAT], ["إجازة", HOL]])("%s: لا حضور ولا حفظ ولا ترسيخ ولا مراجعة ولا اعتماد ولا فتح", async (_n, date) => {
    const s = await scaffold();
    const base = { studentId: s.student.id, date, actorId: s.teacher.id };
    const now = new Date(`${date}T09:00:00Z`);
    const attempts = [
      recordSession({ circleId: s.circle.id, date, exceptions: [], recorderId: s.teacher.id, now }, prisma),
      markStudentAttendance({ circleId: s.circle.id, studentId: s.student.id, status: AttendanceStatus.PRESENT, date, recorderId: s.teacher.id, now }, prisma),
      recordHifz({ studentId: s.student.id, date, fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 5, attempts: 1, mastered: true, teacherId: s.teacher.id }, prisma),
      recordTarseekh({ ...base, done: true }, prisma),
      recordMurajaah({ ...base, count: 1 }, prisma),
      recordExtra({ ...base, kind: "hifz" }, prisma),
      recordQaidahSession({ ...base, mastered: true }, prisma),
      deferSession(base, prisma),
      approveAttendanceDay(s.circle.id, date, s.teacher.id, prisma, now),
      unlockAttendanceDay({ circleId: s.circle.id, date, reason: "سبب", actorId: s.manager.id }, prisma, now),
    ];
    for (const r of await Promise.allSettled(attempts)) expect(r).toMatchObject({ status: "rejected", reason: { key: "notClassDay" } });
    expect(await prisma.attendance.count()).toBe(0);
    expect(await prisma.dailySession.count()).toBe(0);
  });
});

describe("ما سُجّل سابقاً يُخفى ولا يُحذف", () => {
  it("لا يدخل الرئيسة ولا التحليلات ولا الأيّام غير المعتمدة، ونقاطه لا تُمسّ", async () => {
    const s = await scaffold();
    for (const day of [FRI, SAT, HOL, SUN]) await s.absent(day);
    const item = await createPointItem(s.manager.id, { nameAr: "غياب", value: -10, grantSource: PointGrantSource.AUTO, eventType: AutoEventType.ATTENDANCE_ABSENT });
    await prisma.pointTransaction.create({ data: { studentId: s.student.id, pointItemId: item.id, amount: -10, grantSource: PointGrantSource.AUTO } });

    const home = await getAdminHome({ id: s.manager.id, roles: s.manager.roles }, NOW, prisma);
    expect(home.comparison.month[0]).toMatchObject({ uploadedDays: 1, pct: { attendance: 0 } }); // الأحد وحده
    expect(home.monthDays).toContain(SUN);
    for (const day of [FRI, SAT, HOL]) expect(home.monthDays).not.toContain(day);
    expect(home.uploads[0].cells.map((x) => x.date)).toEqual(home.monthDays);

    const overview = await getAnalyticsOverview([Role.SUPER_ADMIN], s.manager.id, "day", NOW, prisma);
    expect(overview.circles!.series.map((x) => x.label)).toEqual(["05-05", "05-06", "05-07", "05-10", "05-11", "05-13", "05-14"]);
    expect(overview.circles!.series.reduce((n, x) => n + x.total, 0)).toBe(1);
    expect(overview.muddakir?.series).toHaveLength(7);
    expect(overview.muddakir?.series.map((x) => x.label)).toContain("05-08"); // مُدّكِر سبعة أيّام

    expect((await listUnapprovedDays(s.manager.id, prisma, NOW)).map((x) => x.date)).toEqual([SUN]);
    expect(await prisma.attendance.count()).toBe(4);
    expect(await getBalance(s.student.id, prisma)).toBe(-10);
  });

  it("المعلّم يرى «لا حلقة»، والوليّ لا يرى غياباً، وأسبوع الإجازة لا تقرير له", async () => {
    const s = await scaffold();
    await s.absent(FRI);
    expect((await getUnifiedBoard(s.teacher.id, s.circle.id, FRI, prisma)).noClass).toEqual({ holiday: null, next: SUN });
    expect((await getUnifiedBoard(s.teacher.id, s.circle.id, SUN, prisma)).noClass).toBeNull();
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const relation = await createGuardianRelation(prisma);
    await prisma.guardianLink.create({ data: { studentId: s.student.id, guardianId: guardian.id, relationId: relation.id, status: "ACTIVE" } });
    expect((await getGuardianChildrenData(guardian.id, FRI, prisma))[0].attendance).toEqual({ status: null, noClass: true });
    await prisma.annualHoliday.create({ data: { nameAr: "أسبوع", startsOn: d("2026-05-17"), endsOn: d("2026-05-21"), createdBy: s.manager.id } });
    expect(await renderWeeklyReport(s.student.id, d("2026-05-17"), prisma)).toBeNull();
  });
});
