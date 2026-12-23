import { GuardianLinkStatus, Role, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { canSubstitute } from "./circle-substitute";
import { aerr } from "./errors";

type Db = PrismaClient | Prisma.TransactionClient;
export interface Reader { id: string; roles: readonly string[] }

/**
 * من يقرأ بيانات طالبٍ بعينه: أدوار `all` كلَّ الطلاب، ومعلّم حلقته النشطة وبديله الموكَّل اليوم، والطالب نفسه، ووليّه المرتبط.
 * (والتوكيل للرصد وحده، فالشهادة تمرّر substitutes=false.)
 * (مجتمعُ الأدوار اتّحادٌ: المعلّم الذي هو وليٌّ أيضاً يرى ابنه في حلقة غيره.)
 */
export async function canReadStudent(reader: Reader, studentId: string, all: readonly Role[], db: Db = prisma, substitutes = true): Promise<boolean> {
  if (reader.roles.some((r) => (all as readonly string[]).includes(r))) return true;
  const [own, teaches, guards] = await Promise.all([
    db.student.count({ where: { id: studentId, userId: reader.id } }),
    db.enrollment.count({ where: { studentId, endedAt: null, circle: { teachers: { some: { teacherId: reader.id, endedAt: null } } } } }),
    db.guardianLink.count({ where: { studentId, guardianId: reader.id, status: { not: GuardianLinkStatus.UNLINKED } } }),
  ]);
  if (own + teaches + guards > 0) return true;
  if (!substitutes) return false;
  const enrollment = await db.enrollment.findFirst({ where: { studentId, endedAt: null, circleId: { not: null } }, select: { circleId: true } });
  return !!enrollment?.circleId && canSubstitute(reader.id, enrollment.circleId, new Date(), db);
}

export async function assertReadsStudent(reader: Reader, studentId: string, all: readonly Role[], db: Db = prisma): Promise<void> {
  if (!(await canReadStudent(reader, studentId, all, db))) throw aerr("studentOutOfScope");
}
