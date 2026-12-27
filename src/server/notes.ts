import { enrolledIn } from "./admin-modes";
import { NoteCategory, NoteStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verr } from "./errors";

// ── أنواع ───────────────────────────────────────────────────────

export type NoteRow = {
  id: string;
  category: NoteCategory;
  body: string;
  status: NoteStatus;
  guardianBody: string | null;
  authorId: string;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
};

export type GuardianNoteRow = {
  id: string;
  category: NoteCategory;
  guardianBody: string | null;
  createdAt: Date;
};

// ── استعلامات ───────────────────────────────────────────────────

/** يتحقّق أنّ المعلّم مرتبط بحلقة الطالب */
async function assertTeacherHasStudent(teacherId: string, studentId: string) {
  const link = await prisma.circleTeacher.findFirst({
    where: {
      teacherId,
      endedAt: null,
      circle: { enrollments: { some: { studentId, ...enrolledIn("circles") } } },
    },
  });
  if (!link) throw verr("notAuthorized");
}

/** ملاحظات الطالب حسب دور الطالب */
export async function getStudentNotes(
  actorId: string,
  actorRoles: Role[],
  studentId: string,
): Promise<NoteRow[] | GuardianNoteRow[]> {
  const isAdmin =
    actorRoles.includes(Role.CIRCLE_MANAGER) ||
    actorRoles.includes(Role.SUPER_ADMIN);
  const isGuardian = actorRoles.includes(Role.GUARDIAN);
  const isTeacher = actorRoles.includes(Role.TEACHER);

  if (isGuardian) {
    const link = await prisma.guardianLink.findFirst({
      where: { guardianId: actorId, studentId, status: "ACTIVE" },
    });
    if (!link) throw verr("notAuthorized");

    return prisma.studentNote.findMany({
      where: { studentId, status: "SENT_TO_GUARDIAN" },
      orderBy: { createdAt: "desc" },
      select: { id: true, category: true, guardianBody: true, createdAt: true },
    });
  }

  if (isTeacher && !isAdmin) {
    await assertTeacherHasStudent(actorId, studentId);
  }

  return prisma.studentNote.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      category: true,
      body: true,
      status: true,
      guardianBody: true,
      authorId: true,
      reviewedById: true,
      reviewedAt: true,
      createdAt: true,
    },
  });
}

/** إنشاء ملاحظة جديدة */
export async function createStudentNote(
  actorId: string,
  actorRoles: Role[],
  studentId: string,
  category: string,
  body: string,
) {
  const isAdmin =
    actorRoles.includes(Role.CIRCLE_MANAGER) ||
    actorRoles.includes(Role.SUPER_ADMIN);

  if (actorRoles.includes(Role.TEACHER) && !isAdmin) {
    await assertTeacherHasStudent(actorId, studentId);
  }

  const enrollment = await prisma.enrollment.findFirst({
    where: { studentId, circleId: { not: null }, endedAt: null },
    orderBy: { startedAt: "desc" },
    select: { circleId: true },
  });
  if (!enrollment?.circleId) throw verr("circleRequired");

  const VALID_CATEGORIES = Object.values(NoteCategory) as string[];
  if (!VALID_CATEGORIES.includes(category)) throw verr("fieldRequiredOrInvalid");

  return prisma.studentNote.create({
    data: {
      studentId,
      circleId: enrollment.circleId,
      authorId: actorId,
      category: category as NoteCategory,
      body: body.trim(),
    },
  });
}

/** تعديل ملاحظة */
export async function updateNote(
  actorId: string,
  actorRoles: Role[],
  noteId: string,
  payload: { body?: string; status?: string; guardianBody?: string },
) {
  const note = await prisma.studentNote.findUnique({ where: { id: noteId } });
  if (!note) return null;

  const isAdmin =
    actorRoles.includes(Role.CIRCLE_MANAGER) ||
    actorRoles.includes(Role.SUPER_ADMIN);
  const isTeacherOnly = actorRoles.includes(Role.TEACHER) && !isAdmin;

  if (isTeacherOnly) {
    if (note.authorId !== actorId || note.status !== "NEW") throw verr("notAuthorized");
    if (!payload.body?.trim()) throw verr("fieldRequiredGeneric");
    return prisma.studentNote.update({
      where: { id: noteId },
      data: { body: payload.body.trim() },
    });
  }

  if (isAdmin) {
    const data: Record<string, unknown> = {};
    if (payload.status) {
      const VALID_STATUSES = Object.values(NoteStatus) as string[];
      if (!VALID_STATUSES.includes(payload.status)) throw verr("fieldRequiredOrInvalid");
      data.status = payload.status;
      if (payload.status !== "NEW") {
        data.reviewedById = actorId;
        data.reviewedAt = new Date();
      }
    }
    if (payload.guardianBody !== undefined) data.guardianBody = payload.guardianBody;
    return prisma.studentNote.update({ where: { id: noteId }, data });
  }

  throw verr("notAuthorized");
}

/** ملاحظات اليوم لحلقة (للتقرير اليومي) */
export async function getCircleDayNotes(
  circleId: string,
  dayStart: Date,
  dayEnd: Date,
) {
  return prisma.studentNote.findMany({
    where: {
      circleId,
      createdAt: { gte: dayStart, lt: dayEnd },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      category: true,
      body: true,
      status: true,
      guardianBody: true,
      authorId: true,
      student: { select: { user: { select: { nameAsInId: true } } } },
    },
  });
}
