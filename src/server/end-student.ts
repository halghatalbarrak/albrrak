import { MuddakirFaceState, ProgramKey, Role, StudentState, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { getBalance } from "./economy";
import { aerr, verr } from "./errors";
import { endTrial } from "./muddakir-trial-period";
import { muddakirCaps } from "./muddakir-staff";
import { closeProgramHistory } from "./program-placement";

// ═══════════════ إنهاء صفة الحافظ والطالب بلا حذف (قرار مدير المنصّة، ديسمبر ٢٠٢٦) ═══════════════
//
// غير الفصل النهائيّ (muddakir-expel): لا يُحذف هنا سجلّ. تُختم الإسنادات المفتوحة بتاريخها، ويرجع إن أُلحق من جديد.

/** ما في الحساب من سجلّات: أعدادٌ وحدها. */
export interface AccountRecords {
  hafiz: boolean;
  student: boolean;
  /** آخر يومٍ له فيه عمل، أو null. */
  lastDay: string | null;
  counts: { faces: number; days: number; sessions: number; errors: number; tests: number; certificates: number; attendance: number; points: number; pointMoves: number; purchases: number; children: number; supervised: number };
}

const LEFT: readonly StudentState[] = [StudentState.WITHDRAWN, StudentState.COMPLETED, StudentState.GRADUATED, StudentState.REJECTED];
/** أما زال طالباً؟ قيدٌ نشط، أو لم يخرج بعد. */
export const isStillStudent = (s: { state: StudentState; enrollments: readonly unknown[] }): boolean => s.enrollments.length > 0 || !LEFT.includes(s.state);

/** الصلاحيّة على المسار (إدارة المستخدمين). */
export async function accountRecords(userId: string, db: PrismaClient = prisma): Promise<AccountRecords> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { student: { select: { id: true, state: true, enrollments: { where: { endedAt: null }, select: { program: { select: { key: true } } } } } } },
  });
  if (!user) throw verr("userNotFound");
  const [children, supervised] = await Promise.all([
    db.guardianLink.count({ where: { guardianId: userId, status: { not: "UNLINKED" } } }),
    db.muddakirSupervision.count({ where: { supervisorId: userId, endedAt: null } }),
  ]);
  const s = user.student;
  const none = { faces: 0, days: 0, sessions: 0, errors: 0, tests: 0, certificates: 0, attendance: 0, points: 0, pointMoves: 0, purchases: 0 };
  if (!s) return { hafiz: false, student: false, lastDay: null, counts: { ...none, children, supervised } };

  const mine = { studentId: s.id };
  const lastOf = { where: mine, orderBy: { dayDate: "desc" as const }, select: { dayDate: true } };
  const [faces, days, wards, sessions, errors, tests, certificates, attendance, points, pointMoves, purchases, day, ward, session] = await Promise.all([
    db.muddakirFace.count({ where: { ...mine, state: { not: MuddakirFaceState.NEW } } }), db.muddakirDay.count({ where: mine }), db.muddakirWardDay.count({ where: mine }),
    db.dailySession.count({ where: mine }), db.muddakirError.count({ where: mine }), db.muddakirRecitation.count({ where: mine }),
    db.certificate.count({ where: mine }), db.attendance.count({ where: mine }), getBalance(s.id, db), db.pointTransaction.count({ where: mine }), db.purchase.count({ where: mine }),
    db.muddakirDay.findFirst(lastOf), db.muddakirWardDay.findFirst(lastOf), db.dailySession.findFirst({ where: mine, orderBy: { date: "desc" }, select: { date: true } }),
  ]);
  const last = [day?.dayDate, ward?.dayDate, session?.date].flatMap((d) => (d ? [d.toISOString().slice(0, 10)] : [])).sort().at(-1) ?? null;
  return {
    hafiz: s.enrollments.some((e) => e.program?.key === ProgramKey.MUDDAKIR), student: isStillStudent(s), lastDay: last,
    counts: { faces, days: days + wards, sessions, errors, tests, certificates, attendance, points, pointMoves, purchases, children, supervised },
  };
}

/** ينهي صفة الحافظ والطالب، ويبقى كلّ سجلّ. يُستدعى داخل معاملة. ومن لا صفة له لا يتغيّر. */
export async function endStudent(actorId: string, userId: string, tx: Prisma.TransactionClient): Promise<void> {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { roles: true, student: { select: { id: true, state: true } } } });
  if (!user) throw verr("userNotFound");
  if (user.roles.includes(Role.STUDENT)) await tx.user.update({ where: { id: userId }, data: { roles: { set: user.roles.filter((r) => r !== Role.STUDENT) } } });
  if (!user.student) return;
  const studentId = user.student.id;
  const now = new Date();
  const active = await tx.enrollment.findFirst({ where: { studentId, endedAt: null }, select: { id: true, program: { select: { key: true } } } });
  if (!active && LEFT.includes(user.student.state)) return;

  if (active?.program?.key === ProgramKey.MUDDAKIR) {
    const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { roles: true } });
    if (!(await muddakirCaps(tx, { id: actorId, roles: actor.roles })).manage) throw aerr("notAuthorizedInMuddakir");
    // وهو في برنامج حصادٍ مفتوح يختلّ توزيع غيره.
    const open = (await tx.quranDay.findMany({ where: { closedAt: null }, select: { id: true } })).map((d) => d.id);
    if (open.length && (await tx.quranDayAttendance.count({ where: { dayId: { in: open }, studentId } }))) throw verr("endStudentHarvestOpen");
  }

  const mine = { studentId, endedAt: null };
  await tx.enrollment.updateMany({ where: mine, data: { endedAt: now } });
  await closeProgramHistory(tx, studentId, now);
  await tx.student.update({ where: { id: studentId }, data: { state: StudentState.WITHDRAWN, pendingProgramId: null, pendingTrackId: null, pendingFrom: null } });
  await tx.trackAssignment.updateMany({ where: mine, data: { endedAt: now } });
  await tx.muddakirSupervision.updateMany({ where: mine, data: { endedAt: now } });
  await tx.muddakirListening.updateMany({ where: mine, data: { endedAt: now } });
  await tx.muddakirDeputy.updateMany({ where: { studentId, cancelledAt: null, endsOn: { gte: new Date(`${makkahDayDate(now)}T00:00:00.000Z`) } }, data: { cancelledAt: now, cancelledBy: actorId } });
  await endTrial(studentId, actorId, tx, now);
  await tx.muddakirTrial.updateMany({ where: { companionId: studentId, endedAt: null }, data: { companionId: null, companionSince: null } });
  await tx.auditLog.create({ data: { action: "UPDATE", entity: "User", entityId: userId, actorId, label: "STUDENT −" } });
}
