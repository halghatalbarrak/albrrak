import { AttendanceStatus, ProgramKey, QaidahEvalResult, StageKind } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setTestClassDays } from "@/lib/circle-days";
import { getCirclesComparison } from "../circles-comparison";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeAll(() => setTestClassDays([]));
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-13T15:00:00Z"); // الأربعاء
const at = (d: string) => new Date(`${d}T00:00:00Z`);

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, program.id);
  const teacher = await createUser(prisma);
  const join = async (startedAt = "2026-01-01") => {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id, startedAt: at(startedAt) } });
    return student.id;
  };
  const attend = (studentId: string, date: string, status: AttendanceStatus) => prisma.attendance.create({ data: { studentId, circleId: circle.id, date: at(date), status, recordedBy: teacher.id } });
  const row = async () => {
    const r = await getCirclesComparison([circle], NOW, prisma);
    return { week: r.week[0], month: r.month[0] };
  };
  return { program, circle, teacher, join, attend, row };
}
const { PRESENT, LATE, ABSENT_UNEXCUSED } = AttendanceStatus;

describe("مقارنة الحلقات", () => {
  it("النسبة من طلاب الحلقة × أيّامها المرفوعة، والتغيّر عن الأسبوع الماضي، بلا جمعةٍ ولا إجازة", async () => {
    const s = await scaffold();
    const [a, b] = [await s.join(), await s.join()];
    await prisma.annualHoliday.create({ data: { nameAr: "إجازة", startsOn: at("2026-05-11"), endsOn: at("2026-05-11"), createdBy: s.teacher.id } });
    await s.attend(a, "2026-05-10", PRESENT); await s.attend(b, "2026-05-10", LATE);
    await s.attend(a, "2026-05-12", PRESENT); await s.attend(b, "2026-05-12", ABSENT_UNEXCUSED);
    await s.attend(a, "2026-05-11", ABSENT_UNEXCUSED); await s.attend(a, "2026-05-08", ABSENT_UNEXCUSED); // إجازة وجمعة
    await s.attend(a, "2026-05-05", PRESENT); await s.attend(b, "2026-05-05", ABSENT_UNEXCUSED); // الأسبوع الماضي ٥٠٪
    await prisma.dailySession.create({ data: { studentId: a, circleId: s.circle.id, date: at("2026-05-10"), hifzMastered: true, tarseekhDone: true, murajaahDone: false } });
    const lesson = await prisma.stage.create({ data: { programId: s.program.id, nameAr: "درس تجريبي", ordinal: 1, kind: StageKind.LESSON } });
    await prisma.qaidahDailyEval.create({ data: { studentId: b, lessonId: lesson.id, date: at("2026-05-10"), result: QaidahEvalResult.MASTERED, evaluatedById: s.teacher.id } });

    const { week, month } = await s.row();
    // مضى الأحد والثلاثاء والأربعاء، والأربعاء لم يُرفع
    expect(week).toMatchObject({ classDays: 3, uploadedDays: 2, pct: { attendance: 75, hifz: 50, tarseekh: 25, murajaah: 0 }, change: { attendance: 25, hifz: 50, tarseekh: 25, murajaah: 0 } });
    expect(month).toMatchObject({ uploadedDays: 3, pct: { attendance: 67 }, change: { attendance: null } });
  });

  it("من انضمّ وسط الأسبوع لا يُعدّ في ما قبله، ومن خرج لا يُعدّ في ما بعده", async () => {
    const s = await scaffold();
    const [a, b, c] = [await s.join(), await s.join("2026-05-12"), await s.join()];
    await prisma.enrollment.updateMany({ where: { studentId: c }, data: { endedAt: at("2026-05-11") } });
    for (const id of [a, c]) await s.attend(id, "2026-05-10", PRESENT);
    for (const id of [a, b]) await s.attend(id, "2026-05-12", PRESENT);
    expect((await s.row()).week.pct.attendance).toBe(100);
  });

  it("أسبوعٌ بلا رفع: لا نسبة، لا صفر", async () => {
    const s = await scaffold();
    await s.join();
    expect((await s.row()).week).toMatchObject({ uploadedDays: 0, pct: { attendance: null }, change: { attendance: null } });
  });
});
