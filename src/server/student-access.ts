import { GuardianLinkStatus, Role, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { aerr } from "./errors";

type Db = PrismaClient | Prisma.TransactionClient;
export interface Reader { id: string; roles: readonly string[] }

/**
 * من يقرأ بيانات طالبٍ بعينه: أدوار `all` كلَّ الطلاب، ومعلّم حلقته النشطة، والطالب نفسه، ووليّه المرتبط.
 * (مجتمعُ الأدوار اتّحادٌ: المعلّم الذي هو وليٌّ أيضاً يرى ابنه في حلقة غيره.)
 */
export async function canReadStudent(reader: Reader, studentId: string, all: readonly Role[], db: Db = prisma): Promise<boolean> {
  if (reader.roles.some((r) => (all as readonly string[]).includes(r))) return true;
  const [own, teaches, guards] = await Promise.all([
    db.student.count({ where: { id: studentId, userId: reader.id } }),
    db.enrollment.count({ where: { studentId, endedAt: null, circle: { teachers: { some: { teacherId: reader.id, endedAt: null } } } } }),
    db.guardianLink.count({ where: { studentId, guardianId: reader.id, status: { not: GuardianLinkStatus.UNLINKED } } }),
  ]);
  return own + teaches + guards > 0;
}

export async function assertReadsStudent(reader: Reader, studentId: string, all: readonly Role[], db: Db = prisma): Promise<void> {
  if (!(await canReadStudent(reader, studentId, all, db))) throw aerr("studentOutOfScope");
}
