import { enrolledIn } from "./admin-modes";
import { GuardianLinkStatus, Role, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { canSubstitute } from "./circle-substitute";
import { aerr } from "./errors";
import { muddakirCaps } from "./muddakir-staff";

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
    db.enrollment.count({ where: { studentId, ...enrolledIn("circles"), circle: { teachers: { some: { teacherId: reader.id, endedAt: null } } } } }),
    db.guardianLink.count({ where: { studentId, guardianId: reader.id, status: { not: GuardianLinkStatus.UNLINKED } } }),
  ]);
  if (own + teaches + guards > 0) return true;
  if (!substitutes) return false;
  const enrollment = await db.enrollment.findFirst({ where: { studentId, ...enrolledIn("circles"), circleId: { not: null } }, select: { circleId: true } });
  return !!enrollment?.circleId && canSubstitute(reader.id, enrollment.circleId, new Date(), db);
}

/** من يرى بطاقة ختمة الطالب: من سبق، ومشرف مُدَّكِر لحفّاظه، وإدارة مُدَّكِر لكلّ حفّاظه. ٤٠٣ إن كان فيهم من ليس له. */
export async function assertReadsKhatm(reader: { id: string; roles: Role[] }, ids: string[], all: readonly Role[], db: PrismaClient = prisma): Promise<void> {
  if (reader.roles.some((r) => all.includes(r))) return;
  const mine = { studentId: { in: ids } };
  const [own, taught, guarded, supervised, caps] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids }, userId: reader.id }, select: { id: true } }),
    db.enrollment.findMany({ where: { ...mine, ...enrolledIn("circles"), circle: { teachers: { some: { teacherId: reader.id, endedAt: null } } } }, select: { studentId: true } }),
    db.guardianLink.findMany({ where: { ...mine, guardianId: reader.id, status: { not: GuardianLinkStatus.UNLINKED } }, select: { studentId: true } }),
    db.muddakirSupervision.findMany({ where: { ...mine, supervisorId: reader.id, endedAt: null }, select: { studentId: true } }),
    muddakirCaps(db, reader),
  ]);
  const huffaz = caps.manage || caps.admin ? await db.muddakirProfile.findMany({ where: mine, select: { studentId: true } }) : [];
  const allowed = new Set([...own.map((s) => s.id), ...[...taught, ...guarded, ...supervised, ...huffaz].map((x) => x.studentId)]);
  for (const id of ids) if (!allowed.has(id) && !(await canReadStudent(reader, id, all, db))) throw aerr("studentOutOfScope");
}

export async function assertReadsStudent(reader: Reader, studentId: string, all: readonly Role[], db: Db = prisma): Promise<void> {
  if (!(await canReadStudent(reader, studentId, all, db))) throw aerr("studentOutOfScope");
}
