import { AttendanceStatus, AutoEventType, PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setTestClassDays } from "@/lib/circle-days";
import { decideExcuse, getSessionRoster, markStudentAttendance, recordSession } from "../attendance";
import { createPointItem, getBalance } from "../economy";
import { getGuardianChildrenData } from "../guardian-page";
import { cancelLeave, listLeaves, requestLeave } from "../leave";
import { listPendingFor } from "../pending";
import { getChildMonth } from "../student-journey";
import { createCircle, createGuardianRelation, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";
import { getUnifiedBoard } from "../unified-session";

beforeAll(() => setTestClassDays([]));
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const NOW = new Date("2026-05-10T09:00:00Z"); // أحد
const at = (iso: string) => new Date(`${iso}T09:00:00Z`);

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, program.id);
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  const manager = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
  const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
  const relation = await createGuardianRelation(prisma);
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id, startedAt: d("2026-01-01") } });
  const { student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id, startedAt: d("2026-01-01") } });
  await prisma.guardianLink.create({ data: { studentId: student.id, guardianId: guardian.id, relationId: relation.id, status: "ACTIVE" } });
  await prisma.annualHoliday.create({ data: { nameAr: "إجازة تجريبية", startsOn: d("2026-05-12"), endsOn: d("2026-05-12"), createdBy: manager.id } });
  await createPointItem(manager.id, { nameAr: "غياب", value: -10, grantSource: PointGrantSource.AUTO, eventType: AutoEventType.ATTENDANCE_ABSENT });
  const ask = (from: string, to = from, weekdays: number[] | null = null) =>
    requestLeave({ studentId: student.id, from, to, weekdays, reason: "سفر", requestedBy: guardian.id }, prisma, NOW);
  const approve = (approvalId: string) => decideExcuse({ approvalId, decidedBy: manager.id, decision: "APPROVED" }, prisma);
  const status = async (day: string) => (await getUnifiedBoard(teacher.id, circle.id, day, prisma)).students[0].attendanceStatus;
  return { circle, teacher, manager, guardian, student, ask, approve, status };
}

describe("طلب الاستئذان", () => {
  it("مدّةٌ تُعتمد مرّةً واحدة وتتخطّى الجمعة والسبت والإجازة", async () => {
    const s = await scaffold();
    const leave = await s.ask("2026-05-11", "2026-05-17");
    expect(await s.status("2026-05-11")).toBeNull(); // قبل الاعتماد لا أثر
    const { approvals } = await listPendingFor({ id: s.manager.id, roles: s.manager.roles }, prisma);
    expect(approvals.others).toMatchObject([{ approvalId: leave.id, kind: "ABSENCE_EXCUSE", leave: { from: "2026-05-11", to: "2026-05-17", weekdays: null, days: 4 } }]);
    await s.approve(leave.id);
    for (const day of ["2026-05-11", "2026-05-13", "2026-05-14", "2026-05-17"]) expect(await s.status(day)).toBe(AttendanceStatus.PRE_EXCUSED);
    expect(await s.status("2026-05-18")).toBeNull();
    expect(await listLeaves(s.guardian.id, s.student.id, prisma, NOW)).toMatchObject([{ state: "APPROVED", days: 4, left: 4 }]);
    expect(await prisma.attendance.count()).toBe(0); // لا سجلّات تُكتب مسبقاً
  });

  it("المتكرّر: أيّامه المختارة وحدها", async () => {
    const s = await scaffold();
    await s.approve((await s.ask("2026-05-10", "2026-06-10", [1, 3])).id);
    expect(await s.status("2026-05-11")).toBe(AttendanceStatus.PRE_EXCUSED);
    expect(await s.status("2026-05-13")).toBe(AttendanceStatus.PRE_EXCUSED);
    expect(await s.status("2026-05-14")).toBeNull();
  });

  it("يرفض ما لا يصحّ", async () => {
    const s = await scaffold();
    const bad: [() => Promise<unknown>, string][] = [
      [() => s.ask("2026-05-09"), "preExcuseFutureOnly"],
      [() => s.ask("2026-05-13", "2026-05-11"), "leaveEndBeforeStart"],
      [() => s.ask("2026-05-10", "2026-09-11"), "leaveTooLong"],
      [() => s.ask("2026-05-15", "2026-05-16"), "leaveNoClassDays"],
      [() => s.ask("2026-05-12"), "leaveNoClassDays"],
      [() => s.ask("2026-05-10", "2026-05-30", []), "leaveWeekdaysRequired"],
      [() => s.ask("2026-05-10", "2026-05-30", [5]), "leaveWeekdaysRequired"],
      [() => s.ask("2026-02-31"), "leaveDatesRequired"],
    ];
    for (const [ask, key] of bad) await expect(ask()).rejects.toMatchObject({ key });
    await s.ask("2026-05-10", "2026-09-10", [0]); // أربعة أشهرٍ تماماً
    await expect(s.ask("2026-05-17")).rejects.toMatchObject({ key: "leaveOverlaps" });
    await s.ask("2026-05-18"); // اثنين: لا يتقاطع مع كلّ أحد
  });

  it("ليس لغير وليّه أو من يعتمده طلبٌ ولا قراءةٌ ولا إلغاء", async () => {
    const s = await scaffold();
    const other = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const leave = await s.ask("2026-05-11");
    await expect(requestLeave({ studentId: s.student.id, from: "2026-05-13", to: "2026-05-13", reason: "سفر", requestedBy: other.id }, prisma, NOW)).rejects.toMatchObject({ key: "excuseByStudentOrGuardian" });
    await expect(listLeaves(other.id, s.student.id, prisma, NOW)).rejects.toMatchObject({ key: "excuseByStudentOrGuardian" });
    await expect(cancelLeave({ approvalId: leave.id, actorId: other.id }, prisma, NOW)).rejects.toBeTruthy();
    await expect(cancelLeave({ approvalId: leave.id, actorId: s.teacher.id }, prisma, NOW)).rejects.toBeTruthy();
  });
});

describe("«مستأذن» بلا خصم", () => {
  it("من لم يُرصد، ومن رُصد «غائب»، يُحفظ «مستأذن» بلا خصم؛ ومن حضر فهو حاضر", async () => {
    const s = await scaffold();
    await s.approve((await s.ask("2026-05-11", "2026-05-14")).id);
    expect((await getSessionRoster(s.circle.id, "2026-05-11", "circles", prisma))[0].status).toBe(AttendanceStatus.PRE_EXCUSED);
    const save = (day: string, exceptions: { studentId: string; status: AttendanceStatus }[]) => recordSession({ circleId: s.circle.id, date: day, exceptions, recorderId: s.teacher.id, now: at(day) }, prisma);
    await save("2026-05-11", []);
    await save("2026-05-13", [{ studentId: s.student.id, status: AttendanceStatus.ABSENT_UNEXCUSED }]);
    const one = { circleId: s.circle.id, studentId: s.student.id, date: "2026-05-14", recorderId: s.teacher.id, now: at("2026-05-14") };
    expect((await markStudentAttendance({ ...one, status: AttendanceStatus.ABSENT_UNEXCUSED }, prisma)).status).toBe(AttendanceStatus.PRE_EXCUSED);
    expect((await prisma.attendance.findMany()).map((x) => [x.status, x.excuseAcceptedBy])).toEqual(Array(3).fill([AttendanceStatus.PRE_EXCUSED, s.manager.id]));
    expect(await getBalance(s.student.id, prisma)).toBe(0);
    expect((await markStudentAttendance({ ...one, status: AttendanceStatus.PRESENT }, prisma)).status).toBe(AttendanceStatus.PRESENT);
  });

  it("ما رُصد «غائب» قبل الاعتماد يصير «مستأذن» ويعود خصمه مرّةً واحدة", async () => {
    const s = await scaffold();
    const leave = await s.ask("2026-05-11", "2026-05-13");
    await recordSession({ circleId: s.circle.id, date: "2026-05-11", exceptions: [{ studentId: s.student.id, status: AttendanceStatus.ABSENT_UNEXCUSED }], recorderId: s.teacher.id, now: at("2026-05-11") }, prisma);
    expect(await getBalance(s.student.id, prisma)).toBe(-10);
    await s.approve(leave.id);
    expect(await getBalance(s.student.id, prisma)).toBe(0);
    expect((await prisma.attendance.findFirstOrThrow()).status).toBe(AttendanceStatus.PRE_EXCUSED);
  });

  it("يظهر للوليّ وفي سجلّ الطالب", async () => {
    const s = await scaffold();
    await s.approve((await s.ask("2026-05-11")).id);
    expect((await getGuardianChildrenData(s.guardian.id, "2026-05-11", prisma))[0].attendance).toMatchObject({ status: AttendanceStatus.PRE_EXCUSED });
    const journey = await getChildMonth(s.guardian.id, s.student.id, "2026-05-11", prisma, at("2026-05-11"));
    expect(journey?.days.find((x) => x.date === "2026-05-11")?.attendance).toBe(AttendanceStatus.PRE_EXCUSED);
  });
});

describe("إلغاء ما بقي", () => {
  it("المعتمد: ما مضى يبقى «مستأذن»، وما بعده يعود يوماً عاديّاً، ولا يُلغى مرّتين", async () => {
    const s = await scaffold();
    const leave = await s.ask("2026-05-10", "2026-05-20");
    await s.approve(leave.id);
    const cancel = () => cancelLeave({ approvalId: leave.id, actorId: s.guardian.id }, prisma, at("2026-05-13"));
    await cancel();
    expect(await s.status("2026-05-11")).toBe(AttendanceStatus.PRE_EXCUSED);
    expect(await s.status("2026-05-13")).toBeNull();
    expect(await listLeaves(s.guardian.id, s.student.id, prisma, at("2026-05-13"))).toMatchObject([{ state: "CANCELLED", cancelledFrom: "2026-05-13", left: 0 }]);
    await expect(cancel()).rejects.toMatchObject({ key: "leaveNothingLeft" });
    await s.ask("2026-05-18"); // اليوم الملغى يُستأذن له من جديد
  });

  it("المعلَّق يخرج من قائمة الاعتماد ولا يُعتمد بعدها", async () => {
    const s = await scaffold();
    const leave = await s.ask("2026-05-11", "2026-05-13");
    await cancelLeave({ approvalId: leave.id, actorId: s.guardian.id }, prisma, NOW);
    expect((await listPendingFor({ id: s.manager.id, roles: s.manager.roles }, prisma)).approvals.others).toEqual([]);
    await expect(s.approve(leave.id)).rejects.toMatchObject({ key: "approvalAlreadyDecided" });
    expect(await s.status("2026-05-11")).toBeNull();
  });
});
