import { enrolledIn } from "./admin-modes";
import { ApprovalKind, ApprovalStatus, type Prisma, type PrismaClient } from "@prisma/client";
import { leaveCovers, leaveDays, addMonths, LEAVE_MAX_MONTHS, type LeaveSpan } from "@/lib/leave";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { listAnnualHolidays } from "./annual-holidays";
import { assertCapability } from "./authz";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";

// استئذان وليّ الأمر: طلبٌ واحدٌ يُعتمد مرّةً واحدة بمسار الاستئذان القائم (Approval · ABSENCE_EXCUSE).
// أيّامه لا تُكتب سجلّاتِ حضورٍ عند الاعتماد، بل تُقرأ منه: فيراها المعلّم «مستأذن» قبل الرصد،
// ويُحفظ اليوم «مستأذن» إن رُصد، وإلغاء ما بقي لا يحذف شيئاً.

type Db = PrismaClient | Prisma.TransactionClient;

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

/** مدّة الاستئذان من بيان الاعتماد؛ والطلب القديم ليومٍ واحدٍ يحمل `date` وحده. null لغير الاستئذان المسبق. */
export function leaveOf(payload: unknown): (LeaveSpan & { reason: string }) | null {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (p.targetStatus !== "PRE_EXCUSED") return null;
  const from = p.from ?? p.date, to = p.to ?? p.date;
  if (!isDay(from) || !isDay(to)) return null;
  return {
    from, to,
    weekdays: Array.isArray(p.weekdays) ? p.weekdays.filter((x): x is number => typeof x === "number") : null,
    cancelledFrom: isDay(p.cancelledFrom) ? p.cancelledFrom : null,
    reason: typeof p.reason === "string" ? p.reason : "",
  };
}

export async function assertStudentOrGuardian(actorId: string, studentId: string, db: Db): Promise<void> {
  const student = await db.student.findUnique({ where: { id: studentId }, select: { userId: true } });
  if (!student) throw verr("studentNotFound");
  if (student.userId === actorId) return;
  const link = await db.guardianLink.findFirst({ where: { studentId, guardianId: actorId, status: "ACTIVE" }, select: { id: true } });
  if (!link) throw aerr("excuseByStudentOrGuardian");
}

export interface ApprovedLeave { by: string | null; at: Date | null; reason: string }

/** الاستئذانات المعتمدة لهؤلاء الطلاب: تُسأل عن طالبٍ ويوم. */
export async function approvedLeaves(studentIds: string[], db: Db = prisma): Promise<(studentId: string, day: string) => ApprovedLeave | null> {
  const rows = studentIds.length
    ? await db.approval.findMany({
      where: { kind: ApprovalKind.ABSENCE_EXCUSE, status: ApprovalStatus.APPROVED, subjectId: { in: studentIds } },
      select: { subjectId: true, decidedBy: true, decidedAt: true, payload: true },
    })
    : [];
  const leaves = rows.flatMap((r) => { const l = leaveOf(r.payload); return l ? [{ ...r, l }] : []; });
  return (studentId, day) => {
    const hit = leaves.find((r) => r.subjectId === studentId && leaveCovers(r.l, day));
    return hit ? { by: hit.decidedBy, at: hit.decidedAt, reason: hit.l.reason } : null;
  };
}

export interface LeaveRequestArgs {
  studentId: string;
  from: unknown;
  to: unknown;
  /** أيّام الأسبوع المتكرّرة (٠–٤)، أو null/غيابها لكلّ أيّام المدّة. */
  weekdays?: unknown;
  reason: unknown;
  requestedBy: string;
}

export async function requestLeave(args: LeaveRequestArgs, db: PrismaClient = prisma, now: Date = new Date()) {
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!reason || reason.length > 500) throw verr("excuseReasonRequired");
  const { from, to } = args;
  if (!isDay(from) || !isDay(to)) throw verr("leaveDatesRequired");
  if (from < makkahDayDate(now)) throw verr("preExcuseFutureOnly");
  if (to < from) throw verr("leaveEndBeforeStart");
  if (to > addMonths(from, LEAVE_MAX_MONTHS)) throw verr("leaveTooLong");
  let weekdays: number[] | null = null;
  if (args.weekdays != null) {
    if (!Array.isArray(args.weekdays) || !args.weekdays.length || args.weekdays.some((x) => !Number.isInteger(x) || x < 0 || x > 4)) throw verr("leaveWeekdaysRequired");
    weekdays = [...new Set(args.weekdays as number[])].sort();
  }
  const span: LeaveSpan = { from, to, weekdays, cancelledFrom: null };
  const days = leaveDays(span, await listAnnualHolidays(db));
  if (!days.length) throw verr("leaveNoClassDays");

  return db.$transaction(async (tx) => {
    await assertStudentOrGuardian(args.requestedBy, args.studentId, tx);
    if (!(await tx.enrollment.findFirst({ where: { studentId: args.studentId, ...enrolledIn("circles"), circleId: { not: null } }, select: { id: true } }))) throw verr("leaveNoCircle");
    // ضغطتان معاً: الثانية ترى طلب الأولى.
    await tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${args.studentId} FOR UPDATE`;
    const open = await tx.approval.findMany({
      where: { kind: ApprovalKind.ABSENCE_EXCUSE, status: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] }, subjectId: args.studentId },
      select: { payload: true },
    });
    if (open.some((a) => { const l = leaveOf(a.payload); return l && days.some((d) => leaveCovers(l, d)); })) throw verr("leaveOverlaps");
    const approval = await tx.approval.create({
      data: {
        kind: ApprovalKind.ABSENCE_EXCUSE, subjectType: "Student", subjectId: args.studentId, proposedBy: args.requestedBy, status: ApprovalStatus.PENDING,
        payload: { targetStatus: "PRE_EXCUSED", from, to, weekdays, reason },
      },
    });
    await emitEvent(tx, { type: "ABSENCE_EXCUSE_PROPOSED", subjectType: "Approval", subjectId: approval.id, actorId: args.requestedBy, payload: { target: "PRE_EXCUSED", from, to, weekdays } });
    return approval;
  });
}

/** إلغاءُ ما بقي من اليوم فصاعداً. المعلَّق يخرج من قائمة الاعتماد، وما مضى من المعتمد يبقى كما رُصد. */
export async function cancelLeave(args: { approvalId: string; actorId: string }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const today = makkahDayDate(now);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Approval" WHERE "id" = ${args.approvalId} FOR UPDATE`;
    const row = await tx.approval.findUnique({ where: { id: args.approvalId } });
    const leave = row?.kind === ApprovalKind.ABSENCE_EXCUSE ? leaveOf(row.payload) : null;
    if (!row || !leave) throw verr("excuseRequestNotFound");
    try { await assertStudentOrGuardian(args.actorId, row.subjectId, tx); } catch { await assertCapability(args.actorId, "ABSENCE_EXCUSE", db); }
    if (row.status === ApprovalStatus.REJECTED || leave.cancelledFrom || leave.to < today) throw verr("leaveNothingLeft");
    const cancelledFrom = leave.from > today ? leave.from : today;
    await tx.approval.update({
      where: { id: row.id },
      data: {
        payload: { ...(row.payload as Prisma.JsonObject), cancelledFrom },
        ...(row.status === ApprovalStatus.PENDING ? { status: ApprovalStatus.REJECTED, decidedBy: args.actorId, decidedAt: now, decisionNote: "ألغاه مقدّمه" } : {}),
      },
    });
    await emitEvent(tx, { type: "LEAVE_CANCELLED", subjectType: "Approval", subjectId: row.id, actorId: args.actorId, payload: { studentId: row.subjectId, from: cancelledFrom, was: row.status } });
  });
}

export interface LeaveRow extends LeaveSpan {
  id: string;
  reason: string;
  state: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  /** سبب الرفض. */
  note: string | null;
  /** أيّام الحلقات فيه، وما بقي منها من اليوم. */
  days: number;
  left: number;
}

/** استئذانات الابن، الأحدث أوّلاً. */
export async function listLeaves(actorId: string, studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<LeaveRow[]> {
  await assertStudentOrGuardian(actorId, studentId, db);
  const today = makkahDayDate(now);
  const [rows, holidays] = await Promise.all([
    db.approval.findMany({ where: { kind: ApprovalKind.ABSENCE_EXCUSE, subjectId: studentId }, orderBy: { proposedAt: "desc" }, take: 30 }),
    listAnnualHolidays(db),
  ]);
  return rows.flatMap((r): LeaveRow[] => {
    const l = leaveOf(r.payload);
    if (!l) return [];
    const days = leaveDays({ ...l, cancelledFrom: null }, holidays);
    return [{
      ...l, id: r.id, state: l.cancelledFrom ? "CANCELLED" : r.status, note: r.status === ApprovalStatus.REJECTED && !l.cancelledFrom ? r.decisionNote : null,
      days: days.length, left: l.cancelledFrom || r.status === ApprovalStatus.REJECTED ? 0 : days.filter((d) => d >= today).length,
    }];
  });
}
