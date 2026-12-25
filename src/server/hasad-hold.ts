import { HasadCaseStatus, type Prisma, type PrismaClient } from "@prisma/client";

import { verr } from "./errors";

// ═══════════════ إيقاف الحفظ الجديد (الحكم ١٠) ═══════════════
//
// من استحقّ حصاداً توقّف حفظه الجديد حتى ينجح، بلا مهلةٍ تنتهي وحدها. والمراجعة والترسيخ مستمرّان.
// مصدرٌ واحد يُسأل في كلّ مسارٍ يزيد المحفوظ: الجلسة، والزيادة، وتصحيح الموضع، وتسكين المعلّم.

type Db = PrismaClient | Prisma.TransactionClient;

export const OPEN_STATUSES = [HasadCaseStatus.DUE, HasadCaseStatus.AWAITING_APPROVAL];
/** الاستحقاق المفتوح الذي حلّ (الفصليّ يبدأ بيوم بدئه). */
export const holding = (now: Date = new Date()): Prisma.HasadCaseWhereInput => ({ status: { in: OPEN_STATUSES }, dueAt: { lte: now } });

export async function heldStudents(studentIds: string[], db: Db): Promise<Set<string>> {
  if (studentIds.length === 0) return new Set();
  const rows = await db.hasadCase.findMany({ where: { studentId: { in: studentIds }, ...holding() }, select: { studentId: true }, distinct: ["studentId"] });
  return new Set(rows.map((r) => r.studentId));
}

export const isHeld = async (studentId: string, db: Db): Promise<boolean> => (await heldStudents([studentId], db)).size > 0;

export async function assertHifzOpen(studentId: string, db: Db): Promise<void> {
  if (await isHeld(studentId, db)) throw verr("hifzHeldForHasad");
}

/** سبب إيقافه للعرض: ينتظر الحصاد، أو نجح وينتظر اعتماد الإدارة. null لمن ليس موقوفاً. */
export async function getHold(studentId: string, db: Db): Promise<{ awaitingApproval: boolean } | null> {
  const rows = await db.hasadCase.findMany({ where: { studentId, ...holding() }, select: { status: true } });
  return rows.length ? { awaitingApproval: rows.every((r) => r.status === HasadCaseStatus.AWAITING_APPROVAL) } : null;
}
