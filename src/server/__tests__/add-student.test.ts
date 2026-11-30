import { ProgramKey, Role, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { quickAddStudent } from "../add-student";
import { ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createCircle, createProgram, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

async function scaffoldCircle(programKey: ProgramKey) {
  const program = await createProgram(prisma, programKey);
  const circle = await createCircle(prisma, program.id);
  const actor = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  return { program, circle, actor };
}

const baseInput = {
  nameAsInId: "أحمد محمد",
  gender: "MALE" as const,
  guardianPhone: "0501234567",
};

describe("quickAddStudent — منع دون ١٣ في المدّكِر", () => {
  it("طالبٌ ولد قبل أقلّ من ١٣ سنة في المدّكِر ← يُرفض", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.MUDDAKIR);
    const youngBirthDate = new Date();
    youngBirthDate.setFullYear(youngBirthDate.getFullYear() - 10);
    await expect(
      quickAddStudent(actor.id, circle.id, {
        ...baseInput,
        birthDate: youngBirthDate,
        programId: circle.programId!,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("طالبٌ عمره ١٣ فأكثر في المدّكِر ← يُقبَل", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.MUDDAKIR);
    const eligibleBirthDate = new Date();
    eligibleBirthDate.setFullYear(eligibleBirthDate.getFullYear() - 14);
    const result = await quickAddStudent(actor.id, circle.id, {
      ...baseInput,
      birthDate: eligibleBirthDate,
      programId: circle.programId!,
    });
    expect(result.duplicate).toBe(false);
    expect(result.setupComplete).toBe(true);
  });
});

describe("quickAddStudent — نتيجة اختبار القراءة", () => {
  it("لا نتيجة ← IN_MARAQI وsetupComplete=true", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.MARAQI);
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 10);
    const result = await quickAddStudent(actor.id, circle.id, {
      ...baseInput,
      birthDate,
      programId: circle.programId!,
    });
    expect(result.setupComplete).toBe(true);
    const student = await prisma.student.findUnique({ where: { id: result.studentId }, select: { state: true } });
    expect(student?.state).toBe(StudentState.IN_MARAQI);
  });

  it("readingTestResult=FAILED ← AWAITING_READING_TEST وsetupComplete=false", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.MARAQI);
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 10);
    const result = await quickAddStudent(actor.id, circle.id, {
      ...baseInput,
      birthDate,
      programId: circle.programId!,
      readingTestResult: "FAILED",
    });
    expect(result.setupComplete).toBe(false);
    const student = await prisma.student.findUnique({ where: { id: result.studentId }, select: { state: true } });
    expect(student?.state).toBe(StudentState.AWAITING_READING_TEST);
  });

  it("readingTestResult=PASSED ← IN_MARAQI وsetupComplete=true", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.MARAQI);
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 10);
    const result = await quickAddStudent(actor.id, circle.id, {
      ...baseInput,
      birthDate,
      programId: circle.programId!,
      readingTestResult: "PASSED",
    });
    expect(result.setupComplete).toBe(true);
    const student = await prisma.student.findUnique({ where: { id: result.studentId }, select: { state: true } });
    expect(student?.state).toBe(StudentState.IN_MARAQI);
  });
});

describe("quickAddStudent — سجلّ البرنامج والحدث", () => {
  it("يُنشئ ProgramEnrollmentHistory وEvent(STUDENT_ENROLLED)", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.MARAQI);
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 10);
    const result = await quickAddStudent(actor.id, circle.id, {
      ...baseInput,
      birthDate,
      programId: circle.programId!,
    });
    const history = await prisma.programEnrollmentHistory.findFirst({ where: { studentId: result.studentId } });
    expect(history?.reason).toBe("ENROLLED");
    const event = await prisma.event.findFirst({ where: { subjectId: result.studentId, type: "STUDENT_ENROLLED" } });
    expect(event).not.toBeNull();
  });
});
