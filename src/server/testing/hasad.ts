import { ProgramKey, Role, StageKind, StudentState } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { recordHifz } from "../daily-session";
import { finishAttempt, openAttempt, type AttemptOutcome } from "../hasad-cases";
import { createProgram, createStudent, createUser, seedMushafFaces } from "./factories";
import { prisma } from "./helpers";

export const daysAgo = (n: number) => makkahDayDate(new Date(Date.now() - n * 86_400_000));

/**
 * عالمُ حصادٍ مصغَّر: ثلاثة أحزاب (٦٠ و٥٩ و٥٨)، والمرحلة الأولى تنتهي بنهاية النبأ (الحزب ٥٩)، والثانية بالجنّ.
 * فإتمام ٦٠ حصادُ حزب، وإتمام ٥٩ حصادُ مرحلة.
 */
export async function hasadWorld(students = 1) {
  await seedMushafFaces(prisma);
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const stage = (ordinal: number, nameAr: string, fromSurah: number, toSurah: number, toAyah: number) => prisma.stage.create({
    data: { programId: program.id, kind: StageKind.MAIN_STAGE, ordinal, nameAr, fromSurah, fromAyah: 1, toSurah, toAyah },
  });
  const main = await stage(1, "الأصلية الأولى", 114, 78, 40);
  const main2 = await stage(2, "الأصلية الثانية", 77, 72, 28);
  const hizb = (ordinal: number, hizbNumber: number, parentId: string, fromSurah: number, toSurah: number, toAyah: number) => prisma.stage.create({
    data: { programId: program.id, kind: StageKind.SUB_STAGE, ordinal, nameAr: `ح${hizbNumber}`, parentId, hizbNumber, fromSurah, fromAyah: 1, toSurah, toAyah },
  });
  const h60 = await hizb(1, 60, main.id, 87, 114, 6);
  const h59 = await hizb(2, 59, main.id, 78, 86, 17);
  const h58 = await hizb(3, 58, main2.id, 72, 77, 50);
  const circle = await prisma.circle.create({ data: { nameAr: "حلقة", timeSlot: "MAGHRIB", gender: "MALE", programId: program.id } });
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
  const ids: string[] = [];
  for (let i = 0; i < students; i++) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
    await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
    ids.push(student.id);
  }
  const [reciter, manager] = [await createUser(prisma, { roles: [Role.RECITER] }), await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] })];
  const examiner = { id: reciter.id, roles: [Role.RECITER] };
  const student = ids[0]!;

  /** حفظٌ من أوّل سورةٍ إلى موضع. */
  const hifz = (day: number, fromSurah: number, toSurah: number, toAyah: number, mastered = true, studentId = student) =>
    recordHifz({ studentId, teacherId: teacher.id, date: daysAgo(day), fromSurah, fromAyah: 1, toSurah, toAyah, attempts: 1, mastered }, prisma);
  const state = async (stageId: string, studentId = student) =>
    (await prisma.stageProgress.findUnique({ where: { studentId_stageId: { studentId, stageId } } }))?.state ?? null;
  const openCaseOf = (studentId = student) => prisma.hasadCase.findFirstOrThrow({ where: { studentId, status: { in: ["DUE", "AWAITING_APPROVAL"] } }, orderBy: { createdAt: "desc" } });
  /** جلسةٌ كاملةٌ بهذا العدد من الأخطاء (ستّةٌ فأكثر رسوب). */
  const harvest = async (caseId: string, errors = 0): Promise<AttemptOutcome> => {
    const v = await openAttempt(examiner, caseId, prisma);
    const { surah, from } = v.steps[0]!.parts[0]!;
    return finishAttempt(examiner, caseId, {
      attemptId: v.attemptId, position: v.steps.length - 1,
      findings: { errors: Array.from({ length: errors }, () => ({ step: 0, errorType: "WORD", surah, ayah: from })), hesitations: [] },
    }, prisma);
  };
  return { program, main, main2, h60, h59, h58, circle, teacher, reciter, examiner, manager, boss: { id: manager.id, roles: [Role.CIRCLE_MANAGER] }, student, ids, hifz, state, openCaseOf, harvest };
}
