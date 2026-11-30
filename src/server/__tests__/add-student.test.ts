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

describe("quickAddStudent — الحالة الابتدائية مباشرة بلا اختبار تحديد مستوى (#280)", () => {
  it("مراقي ← IN_MARAQI مباشرة وsetupComplete=true", async () => {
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

  it("قاعدة مدنيّة ← IN_QAIDAH مباشرة وsetupComplete=true", async () => {
    const { circle, actor } = await scaffoldCircle(ProgramKey.QAIDAH_MADANIYYAH);
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 10);
    const result = await quickAddStudent(actor.id, circle.id, {
      ...baseInput,
      birthDate,
      programId: circle.programId!,
    });
    expect(result.setupComplete).toBe(true);
    const student = await prisma.student.findUnique({ where: { id: result.studentId }, select: { state: true } });
    expect(student?.state).toBe(StudentState.IN_QAIDAH);
  });
});

describe("قاعدة #280 — لا مسار تسجيل ينتج AWAITING_READING_TEST أو AWAITING_PACE_TEST", () => {
  const FORBIDDEN = [StudentState.AWAITING_READING_TEST, StudentState.AWAITING_PACE_TEST] as const;

  for (const programKey of [ProgramKey.MARAQI, ProgramKey.QAIDAH_MADANIYYAH]) {
    it(`${programKey} لا ينتج حالةً محظورة`, async () => {
      const { circle, actor } = await scaffoldCircle(programKey);
      const birthDate = new Date();
      birthDate.setFullYear(birthDate.getFullYear() - 10);
      const result = await quickAddStudent(actor.id, circle.id, {
        ...baseInput,
        birthDate,
        programId: circle.programId!,
      });
      const student = await prisma.student.findUnique({ where: { id: result.studentId }, select: { state: true } });
      expect(FORBIDDEN).not.toContain(student?.state);
    });
  }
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
    expect(history?.reason).toBe("ASSIGNMENT");
    const event = await prisma.event.findFirst({ where: { subjectId: result.studentId, type: "STUDENT_ENROLLED" } });
    expect(event).not.toBeNull();
  });
});
