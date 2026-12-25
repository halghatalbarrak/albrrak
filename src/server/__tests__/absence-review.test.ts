import { AttendanceStatus, AutoEventType, PointGrantSource, ProgramKey, ProgressState, Role, StageKind, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { confirmAbsence, getAbsenceReview } from "../absence-review";
import { markStudentAttendance, recordSession } from "../attendance";
import { requestAttendanceUnlock, unlockAttendanceDay } from "../attendance-lock";
import { createPointItem, getBalance } from "../economy";
import { prisma, resetDb } from "../testing/helpers";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";

// مراجعة «غائب» المحفوظ خطأً: كشفٌ لا يصحّح بنفسه، وتصحيحٌ يعيد النقاط مرّةً واحدة ولو تكرّر الضغط أو تزامن.
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = "2026-11-10"; // ثلاثاء
const SAVED_AT = new Date("2026-11-10T17:00:00Z");
const NOW = new Date("2026-12-25T09:00:00Z");

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const stage = await prisma.stage.create({ data: { programId: program.id, kind: StageKind.CHAPTER, ordinal: 1, nameAr: "مرحلة" } });
  const circle = await createCircle(prisma, program.id);
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const other = await createUser(prisma, { roles: [Role.TEACHER] });
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
  const { student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  await prisma.stageProgress.create({ data: { studentId: student.id, stageId: stage.id, state: ProgressState.IN_PROGRESS, startedAt: SAVED_AT, attendanceDays: 0 } });
  for (const [eventType, value] of [[AutoEventType.ATTENDANCE_ABSENT, -10], [AutoEventType.ATTENDANCE_PRESENT, 2]] as const) {
    await createPointItem(manager.id, { nameAr: eventType, value, grantSource: PointGrantSource.AUTO, eventType });
  }
  // كما كان الخلل: الحاضر لا يُرسَل، فيُحفظ غائباً ويُخصم منه.
  await recordSession({ circleId: circle.id, date: DAY, exceptions: [], recorderId: teacher.id, now: SAVED_AT }, prisma);
  await prisma.event.updateMany({ where: { type: "ATTENDANCE_RECORDED" }, data: { createdAt: SAVED_AT } });
  await prisma.dailySession.create({ data: { studentId: student.id, circleId: circle.id, date: new Date(`${DAY}T00:00:00Z`), tarseekhDone: true, murajaahDone: true, murajaahCount: 2 } });
  const mark = (status: AttendanceStatus, recorderId = teacher.id) => markStudentAttendance({ circleId: circle.id, studentId: student.id, status, date: DAY, recorderId, now: new Date() }, prisma);
  const open = () => unlockAttendanceDay({ circleId: circle.id, date: DAY, reason: "مراجعة", actorId: manager.id }, prisma);
  const row = async (actorId = teacher.id) => (await getAbsenceReview(actorId, "circles", prisma)).circles[0]?.days[0]?.rows[0];
  const days = async () => (await prisma.stageProgress.findFirstOrThrow({ where: { studentId: student.id } })).attendanceDays;
  return { circle, teacher, manager, other, student, mark, open, row, days };
}

describe("الكشف", () => {
  it("يجمع «غائب» المحفوظ من شاشة الحضور: الحلقة واليوم والتسميع والمخصوم، ولا يغيّر شيئاً", async () => {
    const s = await scaffold();
    const before = await prisma.attendance.findMany();
    const review = await getAbsenceReview(s.teacher.id, "circles", prisma, NOW);
    expect(review).toMatchObject({ pending: 1, canUnlock: false, circles: [{ circleId: s.circle.id, days: [{ date: DAY, locked: true, requested: false }] }] });
    expect(await s.row()).toMatchObject({ studentId: s.student.id, state: "PENDING", recited: ["tarseekh", "murajaah"], deducted: 10, returned: 0 });
    expect(await prisma.attendance.findMany()).toEqual(before);
    expect(await getBalance(s.student.id, prisma)).toBe(-10);
  });

  it("المعلّم حلقاته وحدها، والإدارة كلّها وتفتح اليوم", async () => {
    const s = await scaffold();
    expect(await getAbsenceReview(s.other.id, "circles", prisma, NOW)).toEqual({ pending: 0, canUnlock: false, circles: [] });
    expect(await getAbsenceReview(s.manager.id, "circles", prisma, NOW)).toMatchObject({ pending: 1, canUnlock: true });
  });

  it("ما حُفظ بعد الإصلاح لا يدخل الكشف", async () => {
    const s = await scaffold();
    await prisma.event.updateMany({ where: { type: "ATTENDANCE_RECORDED" }, data: { createdAt: new Date("2026-12-25T00:00:00Z") } });
    expect((await getAbsenceReview(s.teacher.id, "circles", prisma, NOW)).circles).toEqual([]);
  });
});

describe("التصحيح", () => {
  it("مقفلٌ حتى يُفتح اليوم، ثم «حاضر» يعيد النقاط مرّةً واحدة وإن تكرّر", async () => {
    const s = await scaffold();
    await expect(s.mark("PRESENT")).rejects.toMatchObject({ key: "dayLockedRequestUnlock" });
    await requestAttendanceUnlock({ circleId: s.circle.id, date: DAY, reason: "مراجعة", requestedBy: s.teacher.id }, prisma);
    expect((await getAbsenceReview(s.teacher.id, "circles", prisma)).circles[0].days[0]).toMatchObject({ locked: true, requested: true });
    await s.open();
    for (let i = 0; i < 3; i++) await s.mark("PRESENT");
    expect(await getBalance(s.student.id, prisma)).toBe(2); // −١٠ +١٠ +٢
    expect((await prisma.pointTransaction.findMany({ where: { studentId: s.student.id } })).map((t) => t.amount).sort((a, b) => a - b)).toEqual([-10, 2, 10]);
    expect(await s.days()).toBe(1);
    expect(await s.row()).toMatchObject({ state: "CORRECTED", status: "PRESENT", deducted: 0, returned: 10 });
    expect((await getAbsenceReview(s.teacher.id, "circles", prisma)).pending).toBe(0);
  });

  it("ضغطاتٌ متزامنة لا تعيد النقاط ولا تحسب اليوم أكثر من مرّة", async () => {
    const s = await scaffold();
    await s.open();
    await Promise.allSettled(Array.from({ length: 6 }, () => s.mark("PRESENT")));
    expect(await getBalance(s.student.id, prisma)).toBe(2);
    expect(await s.days()).toBe(1);
    expect(await prisma.pointTransaction.count({ where: { studentId: s.student.id, amount: 10 } })).toBe(1);
  });

  it("التراجع يعيد الخصم مرّةً ويعود السجلّ منتظراً", async () => {
    const s = await scaffold();
    await s.open();
    await s.mark("PRESENT");
    await s.mark("ABSENT_UNEXCUSED");
    expect(await getBalance(s.student.id, prisma)).toBe(-10);
    expect(await s.row()).toMatchObject({ state: "PENDING", deducted: 10 });
  });
});

describe("«غائب فعلاً»", () => {
  it("يحسم السجلّ بلا كتابةٍ في الحضور ولا النقاط، وللمعلّم حلقته وحدها", async () => {
    const s = await scaffold();
    const args = { circleId: s.circle.id, studentId: s.student.id, date: DAY };
    await expect(confirmAbsence({ ...args, actorId: s.other.id }, prisma)).rejects.toMatchObject({ key: "onlyYourCircles" });
    await confirmAbsence({ ...args, actorId: s.teacher.id }, prisma);
    expect(await s.row()).toMatchObject({ state: "CONFIRMED", status: "ABSENT_UNEXCUSED", deducted: 10 });
    expect(await getBalance(s.student.id, prisma)).toBe(-10);
    expect(await prisma.attendance.count()).toBe(1);
  });
});
