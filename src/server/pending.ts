/**
 * «ما ينتظرني»: المصدر الواحد لعدّاد «طلبات تنتظرك» وللصفحات التي يُبَتّ فيها.
 * كلّ قائمةٍ هنا هي القائمة نفسها التي تعرضها صفحتها، فالعدد طولُها ولا يُعدّ في مكانٍ آخر.
 */
import type { AdminMode } from "@/lib/admin-mode";
import { idsIn } from "./admin-modes";
import { ApprovalKind, ApprovalStatus, Role, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { listApplicationsForReview } from "./application";
import { listPendingGraduations, type PendingGraduation } from "./graduation";
import { listSuggestionsForAdmin } from "./gift-suggestions";
import { listPendingGuardianGifts, listUndeliveredPurchases } from "./market";
import { listPendingRequests } from "./muddakir-requests";
import { muddakirCaps } from "./muddakir-staff";
import { listPendingStageTransitions, type PendingStageTransition } from "./stage-transition";
import { leaveDays, type LeaveSpan } from "@/lib/leave";
import { listAnnualHolidays } from "./annual-holidays";
import { leaveOf } from "./leave";

/** اعتمادٌ معلَّقٌ ليس له جدولٌ خاصّ في الصفحة (عذر غياب، فتح يوم، قرار تسكين…). */
export interface OtherApproval {
  approvalId: string;
  kind: ApprovalKind;
  /** الطالب، أو الحلقة في فتح يوم الحضور. */
  name: string;
  date: string | null;
  reason: string | null;
  /** مدّة الاستئذان وعدد أيّام الحلقات فيها. */
  leave: (LeaveSpan & { days: number }) | null;
  proposedAt: string;
}

export interface PendingApprovals {
  transitions: PendingStageTransition[];
  graduations: PendingGraduation[];
  others: OtherApproval[];
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** كلّ اعتمادٍ معلَّق في الجانب بلا استثناء نوعٍ (وفتح يوم الحضور للحلقات): ما لا يدخل الجدولين يظهر في «أخرى»، فلا يُعَدّ شيءٌ لا يُرى. */
export async function listPendingApprovals(mode: AdminMode, db: PrismaClient = prisma): Promise<PendingApprovals> {
  const [allTransitions, allGraduations, rows] = await Promise.all([
    listPendingStageTransitions(db),
    listPendingGraduations(db),
    db.approval.findMany({
      where: { status: ApprovalStatus.PENDING },
      orderBy: { proposedAt: "desc" },
      select: { id: true, kind: true, subjectId: true, payload: true, proposedAt: true },
    }),
  ]);
  const listed = new Set([...allTransitions, ...allGraduations].map((r) => r.approvalId));
  const others = rows
    .filter((r) => !listed.has(r.id))
    .map((r) => ({ ...r, p: (r.payload ?? {}) as Record<string, unknown> }))
    .map((r) => ({ ...r, studentId: r.kind === ApprovalKind.ATTENDANCE_UNLOCK ? null : text(r.p.studentId) ?? r.subjectId }));
  // «الحلقات» ما عدا حفّاظ المُدَّكِر، فلا يضيع اعتمادٌ حُذف صاحبه.
  const hafiz = await idsIn("muddakir", [...allTransitions, ...allGraduations, ...others].flatMap((r) => r.studentId ?? []), db);
  const both = mode === "circles" ? await idsIn("circles", [...hafiz], db) : hafiz;
  const here = (r: { studentId: string | null }) => (mode === "muddakir" ? !!r.studentId && hafiz.has(r.studentId) : !r.studentId || !hafiz.has(r.studentId) || both.has(r.studentId));
  const [transitions, graduations, rest] = [allTransitions.filter(here), allGraduations.filter(here), others.filter(here)];
  const [holidays, students, circles] = await Promise.all([
    listAnnualHolidays(db),
    db.student.findMany({
      where: { id: { in: rest.flatMap((r) => r.studentId ?? []) } },
      select: { id: true, user: { select: { nameAsInId: true } } },
    }),
    db.circle.findMany({ where: { id: { in: rest.flatMap((r) => text(r.p.circleId) ?? []) } }, select: { id: true, nameAr: true } }),
  ]);
  const studentName = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  const circleName = new Map(circles.map((c) => [c.id, c.nameAr]));
  const leave = (payload: unknown): OtherApproval["leave"] => {
    const l = leaveOf(payload);
    return l && { from: l.from, to: l.to, weekdays: l.weekdays, cancelledFrom: null, days: leaveDays(l, holidays).length };
  };
  return {
    transitions, graduations,
    others: rest.map((r) => ({
      approvalId: r.id, kind: r.kind,
      name: (r.kind === ApprovalKind.ATTENDANCE_UNLOCK
        ? circleName.get(text(r.p.circleId) ?? "")
        : studentName.get(r.studentId ?? "")) ?? "—",
      date: text(r.p.date), reason: text(r.p.reason) ?? text(r.p.notes),
      leave: r.kind === ApprovalKind.ABSENCE_EXCUSE ? leave(r.payload) : null,
      proposedAt: r.proposedAt.toISOString(),
    })),
  };
}

export interface PendingViewer { id: string; roles: Role[] }

/** ما ينتظر هذا الفاعل بعينه: ما لا يملك فتح صفحته أو البتّ فيه لا يُعَدّ له. */
export async function listPendingFor(viewer: PendingViewer, db: PrismaClient = prisma) {
  const decides = viewer.roles.some((r) => r === Role.CIRCLE_MANAGER || r === Role.SUPER_ADMIN);
  const caps = await muddakirCaps(db, viewer);
  const [applications, deliveries, gifts, approvals, muddakir, suggestions] = await Promise.all([
    decides ? listApplicationsForReview(db) : [],
    decides ? listUndeliveredPurchases(db) : [],
    decides ? listPendingGuardianGifts(viewer.id, db) : [],
    decides ? listPendingApprovals("circles", db) : { transitions: [], graduations: [], others: [] },
    caps.manage ? listPendingRequests(db) : [],
    decides ? listSuggestionsForAdmin(viewer.id, db).then((x) => x.pending) : [],
  ]);
  return { applications, deliveries, gifts, approvals, muddakir, suggestions };
}
