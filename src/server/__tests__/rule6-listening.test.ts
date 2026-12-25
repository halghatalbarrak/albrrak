import { ProgramKey, Role, StageKind, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { recordMurajaah, recordTarseekh } from "../daily-session";
import { openAttempt } from "../hasad-cases";
import { AuthorizationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createProgram, createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// الحكم ٦ (تمييز حاسم): التسميع (ترسيخ/مراجعة) مرنٌ — مسموحٌ لمعلّم الطالب. أما الاختبار
// (الحصاد/الترقية/المحطة) فمحايد — معلّم الطالب ممنوعٌ منه. اختبارٌ يثبت الفصل في الخادم.

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const main = await prisma.stage.create({
    data: { programId: program.id, kind: StageKind.MAIN_STAGE, ordinal: 1, nameAr: "الأصلية الأولى" },
  });
  const sub = await prisma.stage.create({
    data: {
      programId: program.id, kind: StageKind.SUB_STAGE, ordinal: 1, nameAr: "ح60",
      parentId: main.id, hizbNumber: 60, fromSurah: 87, fromAyah: 1, toSurah: 114, toAyah: 6,
    },
  });
  const circle = await prisma.circle.create({
    data: { nameAr: "حلقة", timeSlot: "MAGHRIB", gender: "MALE", programId: program.id },
  });
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
  const { student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  return { teacher, student, sub };
}

describe("الحكم 6 — التسميع مرن، الاختبار محايد", () => {
  it("المعلّم يُسمِّع طالبه (ترسيخ ومراجعة) — مسموح", async () => {
    const { teacher, student } = await scaffold();
    await expect(
      recordTarseekh({ studentId: student.id, date: "2026-05-10", done: true, actorId: teacher.id }, prisma),
    ).resolves.toBeUndefined();
    await expect(
      recordMurajaah({ studentId: student.id, date: "2026-05-10", count: 2, actorId: teacher.id }, prisma),
    ).resolves.toBeUndefined();
  });

  it("المعلّم لا يحصد (يختبر) طالبه — ممنوع في الخادم", async () => {
    const { teacher, student, sub } = await scaffold();
    // حتى لو كان له دور المُسمِّع، وحتى وطالبه مستحقٌّ للحصاد (assertCanExamine أولًا).
    const c = await prisma.hasadCase.create({ data: { studentId: student.id, kind: "HIZB", refId: sub.id } });
    await expect(
      openAttempt({ id: teacher.id, roles: [Role.TEACHER, Role.RECITER] }, c.id, prisma),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });
});
