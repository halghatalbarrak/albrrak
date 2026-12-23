/**
 * «ما ينتظرني»: المصدر الواحد لعدّاد «طلبات تنتظرك» وللصفحات التي يُبَتّ فيها.
 * كلّ قائمةٍ هنا هي القائمة نفسها التي تعرضها صفحتها، فالعدد طولُها ولا يُعدّ في مكانٍ آخر.
 */
import { ApprovalKind, ApprovalStatus, Role, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { listApplicationsForReview } from "./application";
import { listPendingGraduations, type PendingGraduation } from "./graduation";
import { listPendingGuardianGifts, listUndeliveredPurchases } from "./market";
import { listPendingRequests } from "./muddakir-requests";
import { muddakirCaps } from "./muddakir-staff";
import { listPendingStageTransitions, type PendingStageTransition } from "./stage-transition";

/** اعتمادٌ معلَّقٌ ليس له جدولٌ خاصّ في الصفحة (عذر غياب، فتح يوم، قرار تسكين…). */
export interface OtherApproval {
  approvalId: string;
  kind: ApprovalKind;
  /** الطالب، أو الحلقة في فتح يوم الحضور. */
  name: string;
  date: string | null;
  reason: string | null;
  proposedAt: string;
}

export interface PendingApprovals {
  transitions: PendingStageTransition[];
  graduations: PendingGraduation[];
  others: OtherApproval[];
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** كلّ اعتمادٍ معلَّق بلا استثناء نوعٍ: ما لا يدخل الجدولين يظهر في «أخرى»، فلا يُعَدّ شيءٌ لا يُرى. */
export async function listPendingApprovals(db: PrismaClient = prisma): Promise<PendingApprovals> {
  const [transitions, graduations, rows] = await Promise.all([
    listPendingStageTransitions(db),
    listPendingGraduations(db),
    db.approval.findMany({
      where: { status: ApprovalStatus.PENDING },
      orderBy: { proposedAt: "asc" },
      select: { id: true, kind: true, subjectId: true, payload: true, proposedAt: true },
    }),
  ]);
  const listed = new Set([...transitions, ...graduations].map((r) => r.approvalId));
  const rest = rows
    .filter((r) => !listed.has(r.id))
    .map((r) => ({ ...r, p: (r.payload ?? {}) as Record<string, unknown> }));
  const [students, circles] = await Promise.all([
    db.student.findMany({
      where: { id: { in: rest.map((r) => text(r.p.studentId) ?? r.subjectId) } },
      select: { id: true, user: { select: { nameAsInId: true } } },
    }),
    db.circle.findMany({ where: { id: { in: rest.flatMap((r) => text(r.p.circleId) ?? []) } }, select: { id: true, nameAr: true } }),
  ]);
  const studentName = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  const circleName = new Map(circles.map((c) => [c.id, c.nameAr]));
  return {
    transitions, graduations,
    others: rest.map((r) => ({
      approvalId: r.id, kind: r.kind,
      name: (r.kind === ApprovalKind.ATTENDANCE_UNLOCK
        ? circleName.get(text(r.p.circleId) ?? "")
        : studentName.get(text(r.p.studentId) ?? r.subjectId)) ?? "—",
      date: text(r.p.date), reason: text(r.p.reason) ?? text(r.p.notes),
      proposedAt: r.proposedAt.toISOString(),
    })),
  };
}

export interface PendingViewer { id: string; roles: Role[] }

/** ما ينتظر هذا الفاعل بعينه: ما لا يملك فتح صفحته أو البتّ فيه لا يُعَدّ له. */
export async function listPendingFor(viewer: PendingViewer, db: PrismaClient = prisma) {
  const decides = viewer.roles.some((r) => r === Role.CIRCLE_MANAGER || r === Role.SUPER_ADMIN);
  const caps = await muddakirCaps(db, viewer);
  const [applications, deliveries, gifts, approvals, muddakir] = await Promise.all([
    decides ? listApplicationsForReview(db) : [],
    decides ? listUndeliveredPurchases(db) : [],
    decides ? listPendingGuardianGifts(viewer.id, db) : [],
    decides ? listPendingApprovals(db) : { transitions: [], graduations: [], others: [] },
    caps.manage ? listPendingRequests(db) : [],
  ]);
  return { applications, deliveries, gifts, approvals, muddakir };
}
