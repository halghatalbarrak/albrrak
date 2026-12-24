import { AttendanceStatus, ProgramKey, QaidahEvalResult, Role, StageKind } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { getCirclesDay } from "../report-daily";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = "2026-05-10";
const date = new Date(`${DAY}T00:00:00Z`);

describe("«حلقات اليوم»", () => {
  it("كلّ عددٍ من طلاب الحلقة: من حضر، ومن أتقن، ومن رسّخ، ومن راجع؛ والمعلّم يرى حلقته وحدها", async () => {
    const program = await createProgram(prisma, ProgramKey.MARAQI);
    const [mine, other] = [await createCircle(prisma, program.id), await createCircle(prisma, program.id)];
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.circleTeacher.create({ data: { circleId: mine.id, teacherId: teacher.id } });
    const join = async (circleId: string) => {
      const { student } = await createStudent(prisma);
      await prisma.enrollment.create({ data: { studentId: student.id, circleId, programId: program.id } });
      return student.id;
    };
    const [a, b, c, d] = [await join(mine.id), await join(mine.id), await join(mine.id), await join(mine.id)];
    await join(other.id);
    const attend = (studentId: string, status: AttendanceStatus) => prisma.attendance.create({ data: { studentId, circleId: mine.id, date, status, recordedBy: teacher.id } });
    await attend(a, AttendanceStatus.PRESENT);
    await attend(b, AttendanceStatus.LATE);
    await attend(c, AttendanceStatus.ABSENT_UNEXCUSED);
    await prisma.dailySession.create({ data: { studentId: a, circleId: mine.id, date, hifzMastered: true, tarseekhDone: true, murajaahDone: true, murajaahCount: 3 } });
    await prisma.dailySession.create({ data: { studentId: b, circleId: mine.id, date, hifzMastered: false, tarseekhDone: true, murajaahDone: false } });
    const lesson = await prisma.stage.create({ data: { programId: program.id, nameAr: "درس تجريبي", ordinal: 1, kind: StageKind.LESSON } });
    await prisma.qaidahDailyEval.create({ data: { studentId: d, lessonId: lesson.id, date, result: QaidahEvalResult.MASTERED, evaluatedById: teacher.id } });

    const own = await getCirclesDay(teacher.id, DAY, prisma);
    expect(own.circles).toHaveLength(1);
    expect(own.circles[0]).toMatchObject({ circleId: mine.id, total: 4, attended: 2, mastered: 2, tarseekh: 2, murajaah: 1, uploaded: true });
    expect(own.circles[0].students.find((x) => x.studentId === c)).toMatchObject({ attendanceStatus: AttendanceStatus.ABSENT_UNEXCUSED, hifzMastered: null, tarseekhDone: null, murajaahDone: null });

    const all = await getCirclesDay(null, DAY, prisma);
    expect(all.circles).toHaveLength(2);
    expect(all.circles.find((x) => x.circleId === other.id)).toMatchObject({ total: 1, uploaded: false });
  });
});
