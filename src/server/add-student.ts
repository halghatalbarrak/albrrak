/**
 * إضافة طالب سريعة من الشاشة الموحّدة.
 * الخادم يتحقّق من الصلاحية (معلّم الحلقة أو مدير)، والتكرار، ثم يسجّل في AuditLog.
 */
import { Gender, ProgramHistoryReason, ProgramKey, Role, StudentState, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { findOrCreateGuardian } from "./account";
import { computeAge } from "./age-policy";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { placeMaraqiInternal, placeQaidahInternal } from "./placement-actions";
import { encryptNationalId } from "./national-id";
import { recordProgramEntry } from "./program-placement";
import { enrollInMuddakir } from "./muddakir-enrollment";

export interface QuickAddStudentInput {
  nameAsInId: string;
  birthDate: Date;
  gender: Gender;
  guardianPhone: string;
  guardianName?: string;
  programId: string;
  maraqi?: { reachedSurah: number; reachedAyah: number };
  qaidah?: { currentLessonId: string };
  muddakir?: { track?: number };
  /** رقم الهوية صريحاً — يُشفَّر قبل الحفظ (م٥). */
  nationalId?: string;
  nationality?: string;
  schoolStage?: string;
  studentPhone?: string;
}

export interface QuickAddResult {
  studentId: string;
  userId: string;
  duplicate: boolean;
  setupComplete: boolean;
  /** وليّ الأمر المربوط، وهل أُنشئ حسابه الآن. لا يعودان عند التكرار. */
  guardian?: { id: string; isNew: boolean };
}

/** يتحقّق أنّ المعلّم يدرّس الحلقة، أو أنّ الفاعل مدير. */
export async function assertCanAddToCircle(
  actorId: string,
  actorRoles: Role[],
  circleId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  const isAdmin =
    actorRoles.includes(Role.SUPER_ADMIN) ||
    actorRoles.includes(Role.CIRCLE_MANAGER);
  if (isAdmin) return;
  const link = await db.circleTeacher.findFirst({
    where: { circleId, teacherId: actorId, endedAt: null },
    select: { circleId: true },
  });
  if (!link) throw aerr("sessionOwnStudentsOnly");
}

/**
 * يُضيف طالبًا سريعًا: User + Student + Enrollment + GuardianLink + AuditLog.
 * التكرار: نفس الاسم في نفس الحلقة → يُرجع duplicate:true بدون إنشاء.
 */
export async function quickAddStudent(
  actorId: string,
  circleId: string,
  input: QuickAddStudentInput,
  db: PrismaClient = prisma,
): Promise<QuickAddResult> {
  if (!input.nameAsInId.trim()) throw verr("quickAddNameRequired");
  if (!input.guardianPhone.trim()) throw verr("quickAddGuardianPhoneRequired");
  if (!input.programId) throw verr("quickAddProgramRequired");

  // تحقّق من التكرار: نفس الاسم في نفس الحلقة (إنذار لا حجب)
  const existingEnrollment = await db.enrollment.findFirst({
    where: {
      circleId,
      endedAt: null,
      student: { deletedAt: null, user: { nameAsInId: input.nameAsInId.trim() } },
    },
    select: { id: true },
  });
  if (existingEnrollment) {
    // أعد الطالب الموجود بدون إنشاء جديد
    const existing = await db.enrollment.findFirst({
      where: { id: existingEnrollment.id },
      select: { student: { select: { id: true, userId: true } } },
    });
    return {
      studentId: existing!.student.id,
      userId: existing!.student.userId,
      duplicate: true,
      setupComplete: true,
    };
  }

  // استعلام عن برنامج الطالب لتحديد الحالة الصحيحة
  const program = await db.program.findUnique({ where: { id: input.programId }, select: { key: true } });
  if (!program) throw verr("quickAddProgramRequired");

  // م٤: المدّكِر مشروطٌ بـ١٣ عامًا فأكثر
  if (program.key === ProgramKey.MUDDAKIR) {
    const age = computeAge(input.birthDate, new Date());
    if (age < 13) throw verr("notYetThirteen");
  }

  // الحالة الابتدائية مباشرة بحسب البرنامج — لا اختبار تحديد مستوى (#280)
  const initState: StudentState =
    program.key === ProgramKey.QAIDAH_MADANIYYAH ? StudentState.IN_QAIDAH : StudentState.IN_MARAQI;
  const setupComplete = true;

  // إنشاء الولي (أو البحث عنه)
  const guardian = await findOrCreateGuardian(db, {
    guardianPhone: input.guardianPhone,
    guardianGender: Gender.MALE, // افتراضيّ — يُحدَّث لاحقًا في إعداد الطالب
  });

  const result = await db.$transaction(async (tx) => {
    // سجلّ المستخدم (بلا authId — الطالب أقلّ من ١٣ أو لم يُكمَّل الإعداد)
    const user = await tx.user.create({
      data: {
        nameAsInId: input.nameAsInId.trim(),
        birthDate: input.birthDate,
        gender: input.gender,
        roles: [Role.STUDENT],
        authId: null,
        nationalId: input.nationalId ? encryptNationalId(input.nationalId) : null,
        nationality: input.nationality ?? null,
        phone: input.studentPhone ?? null,
      },
    });

    const student = await tx.student.create({
      data: {
        userId: user.id,
        state: initState,
        schoolStage: input.schoolStage ?? null,
      },
    });

    // القيد في الحلقة
    await tx.enrollment.create({
      data: {
        studentId: student.id,
        circleId,
        programId: input.programId,
      },
    });

    // ربط الولي
    await tx.guardianLink.create({
      data: {
        guardianId: guardian.id,
        studentId: student.id,
        status: "ACTIVE",
      },
    });

    // تحديث اسم الولي إن أُعطي وكان الاسم الحاليّ مولَّدًا تلقائيّاً
    if (input.guardianName?.trim()) {
      const gUser = await tx.user.findUnique({ where: { id: guardian.id }, select: { nameAsInId: true } });
      if (gUser?.nameAsInId.startsWith("ولي أمر (")) {
        await tx.user.update({ where: { id: guardian.id }, data: { nameAsInId: input.guardianName.trim() } });
      }
    }

    // سجلّ البرنامج (ق٦)
    await recordProgramEntry(tx, {
      studentId: student.id,
      programId: input.programId,
      reason: ProgramHistoryReason.ASSIGNMENT,
      actorId,
    });

    // حدث التسجيل
    await emitEvent(tx, {
      type: "STUDENT_ENROLLED",
      subjectType: "Student",
      subjectId: student.id,
      actorId,
    });

    // AuditLog
    await tx.auditLog.create({
      data: {
        action: "CREATE",
        entity: "Student",
        entityId: student.id,
        actorId,
        label: `quick-add:${circleId}`,
      },
    });

    return { studentId: student.id, userId: user.id, duplicate: false };
  });

  // التسكين بعد إتمام المعاملة
  if (program.key === ProgramKey.MARAQI && input.maraqi) {
    await placeMaraqiInternal({ actorId, studentId: result.studentId, ...input.maraqi }, db);
  } else if (program.key === ProgramKey.QAIDAH_MADANIYYAH && input.qaidah) {
    await placeQaidahInternal({ actorId, studentId: result.studentId, currentLessonId: input.qaidah.currentLessonId }, db);
  } else if (program.key === ProgramKey.MUDDAKIR) {
    await enrollInMuddakir({ studentId: result.studentId, actorId, track: input.muddakir?.track, circleId }, db);
  }

  return { ...result, setupComplete, guardian };
}
