import { AttendanceStatus, ProgramKey, QaidahEvalResult, Role, StageKind } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setTestClassDays } from "@/lib/circle-days";
import { getCirclePeriod } from "../circle-period";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeAll(() => setTestClassDays([]));
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-13T15:00:00Z"); // الأربعاء
const at = (d: string) => new Date(`${d}T00:00:00Z`);
const { PRESENT, LATE, ABSENT_UNEXCUSED, ABSENT_EXCUSED, LEFT_NO_PERMISSION } = AttendanceStatus;

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, program.id), other = await createCircle(prisma, program.id);
  const teacher = await createUser(prisma), manager = await createUser(prisma);
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
  const join = async (startedAt = "2026-01-01") => {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id, startedAt: at(startedAt) } });
    return student.id;
  };
  const attend = (studentId: string, date: string, status: AttendanceStatus) => prisma.attendance.create({ data: { studentId, circleId: circle.id, date: at(date), status, recordedBy: teacher.id } });
  return { program, circle, other, teacher: { id: teacher.id, roles: [Role.TEACHER] }, manager: { id: manager.id, roles: [Role.SUPER_ADMIN] }, join, attend };
}

describe("استعراض الحلقة خلال مدّة", () => {
  it("الأيّام: الأحدث أوّلاً، بلا جمعةٍ وسبتٍ ولا إجازةٍ ولا أيّامٍ قادمة؛ والمدد الثلاث", async () => {
    const s = await scaffold();
    await prisma.annualHoliday.create({ data: { nameAr: "إجازة", startsOn: at("2026-05-11"), endsOn: at("2026-05-11"), createdBy: s.manager.id } });
    expect((await getCirclePeriod(s.teacher, null, "week", "circles", prisma, NOW)).days).toEqual(["2026-05-13", "2026-05-12", "2026-05-10", "2026-05-07"]);
    const month = (await getCirclePeriod(s.teacher, null, "month", "circles", prisma, NOW)).days, quarter = (await getCirclePeriod(s.teacher, null, "quarter", "circles", prisma, NOW)).days;
    expect(month.at(-1)).toBe("2026-04-14");
    expect(quarter.at(-1)).toBe("2026-02-15"); // بداية المدّة ١٣ فبراير، وهو جمعة
    expect(quarter.length).toBeGreaterThan(55);
  });

  it("الحضور س من ص: المتأخّر حاضر، وغير المرصود فارغٌ لا يُحسب", async () => {
    const s = await scaffold();
    const id = await s.join();
    await s.attend(id, "2026-05-13", PRESENT); await s.attend(id, "2026-05-12", LATE);
    await s.attend(id, "2026-05-11", ABSENT_UNEXCUSED); await s.attend(id, "2026-05-07", ABSENT_EXCUSED);
    await s.attend(id, "2026-05-08", PRESENT); // جمعة: لا يظهر ولا يُعدّ
    const [x] = (await getCirclePeriod(s.teacher, s.circle.id, "week", "circles", prisma, NOW)).students;
    expect(x.marks).toEqual([PRESENT, LATE, ABSENT_UNEXCUSED, null, ABSENT_EXCUSED]);
    expect(x.attendance).toEqual({ done: 2, of: 4, pct: 50 });
  });

  it("الإنجاز من أيّام الطالب المرصودة، وما لا يخصّه (ترسيخ القاعدة) بلا نسبةٍ لا صفر", async () => {
    const s = await scaffold();
    const [a, b] = [await s.join(), await s.join()];
    for (const d of ["2026-05-13", "2026-05-12"]) { await s.attend(a, d, PRESENT); await s.attend(b, d, PRESENT); }
    await s.attend(a, "2026-05-11", LEFT_NO_PERMISSION);
    await prisma.dailySession.create({ data: { studentId: a, circleId: s.circle.id, date: at("2026-05-13"), hifzMastered: true, tarseekhDone: true, murajaahDone: false } });
    await prisma.dailySession.create({ data: { studentId: a, circleId: s.circle.id, date: at("2026-05-12"), hifzMastered: true, tarseekhDone: false, murajaahDone: false } });
    const lesson = await prisma.stage.create({ data: { programId: s.program.id, nameAr: "درس تجريبي", ordinal: 1, kind: StageKind.LESSON } });
    await prisma.qaidahDailyEval.create({ data: { studentId: b, lessonId: lesson.id, date: at("2026-05-13"), result: QaidahEvalResult.MASTERED, evaluatedById: s.teacher.id } });
    const rows = new Map((await getCirclePeriod(s.teacher, s.circle.id, "week", "circles", prisma, NOW)).students.map((x) => [x.id, x]));
    expect(rows.get(a)).toMatchObject({ attendance: { pct: 67 }, hifz: { done: 2, of: 3, pct: 67 }, tarseekh: { done: 1, of: 3, pct: 33 }, murajaah: { done: 0, of: 3, pct: 0 } });
    expect(rows.get(b)).toMatchObject({ hifz: { done: 1, of: 2, pct: 50 }, tarseekh: { pct: null }, murajaah: { pct: null } });
  });

  it("المعلّم حلقته وحدها، والمدير كلّ الحلقات", async () => {
    const s = await scaffold();
    await s.join();
    expect((await getCirclePeriod(s.teacher, null, "month", "circles", prisma, NOW)).circles.map((c) => c.id)).toEqual([s.circle.id]);
    await expect(getCirclePeriod(s.teacher, s.other.id, "month", "circles", prisma, NOW)).rejects.toMatchObject({ key: "sessionOwnStudentsOnly" });
    const all = await getCirclePeriod(s.manager, s.other.id, "month", "circles", prisma, NOW);
    expect(all.circles).toHaveLength(2);
    expect(all.students).toEqual([]);
    const none = await createUser(prisma);
    expect(await getCirclePeriod({ id: none.id, roles: [Role.TEACHER] }, null, "month", "circles", prisma, NOW)).toMatchObject({ circles: [], circleId: null, students: [] });
  });
});
