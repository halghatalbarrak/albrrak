import { ApprovalKind, ApprovalStatus, HasadAttemptStatus, HasadCaseStatus, HasadType, Role, type PrismaClient } from "@prisma/client";

import { CASE_KINDS, type CaseKind, type EmergencyDelegate, type HasadKind, type HasadSettings } from "@/lib/hasad-rating";
import { newestFirst } from "@/lib/date-order";
import { makkahDayDate } from "@/lib/muddakir";
import { prisma } from "@/lib/prisma";
import { enrolledIn } from "./admin-modes";
import { canExamine } from "./examiner-eligibility";
import { caseLabels, HASAD_EXAMINERS, isHasadManager } from "./hasad-cases";
import { listDrawCircles } from "./hasad-draw";
import { OPEN_STATUSES } from "./hasad-hold";
import { canStartEmergency, listSeasons, namesOf, type SeasonView } from "./hasad-open";
import { getEmergencyDelegates, getHasadSettings } from "./hasad-settings";
import { HASAD_RESTARTED } from "./maraqi-phase";

// بيانات صفحة الحصاد (الحكم ١٠) في نداءٍ واحد، بحسب الدور: الإدارة ترى الجميع، والمختبِر من يجوز له
// حصاده، والمعلّم طلابه يتابعهم ولا يحصدهم.

const RECENT_DAYS = 30;
const RECENT_MAX = 60;

export interface HasadCaseRow {
  id: string; studentId: string; name: string; circle: string; kind: CaseKind; label: string | null;
  /** المحاولة القادمة من ثلاث. */
  attemptNo: number;
  dueOn: string;
  absences: number; absentToday: boolean;
  /** ما سُمع من محاولةٍ لم تكتمل. */
  progress: { done: number; total: number } | null;
  /** اقتراح الانتقال الذي ينتظر الإدارة. */
  approvalId: string | null;
  canStart: boolean; canCancel: boolean;
}
export interface HasadRecentRow { id: string; name: string; circle: string; kind: HasadKind | null; label: string; on: string; rank: string; attemptNo: number }
/** رسالةٌ لطيفة لمن بدأ طالبُه من الفاتحة. */
export interface HasadLetter { studentId: string; name: string; circle: string; on: string }
export interface HasadOverview {
  settings: HasadSettings;
  isManager: boolean;
  canEmergency: boolean;
  delegates: EmergencyDelegate[];
  due: HasadCaseRow[];
  recent: HasadRecentRow[];
  letters: HasadLetter[];
  circles: { id: string; name: string }[];
  seasons: SeasonView[];
}

export async function getHasadOverview(actor: { id: string; roles: Role[] }, db: PrismaClient = prisma): Promise<HasadOverview> {
  const isManager = isHasadManager(actor);
  const examiner = actor.roles.some((r) => HASAD_EXAMINERS.includes(r));
  const mine = isManager ? null : new Set(await ownStudents(actor.id, db));
  const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);

  const [settings, circles, open, recent, restarts, canEmergency, delegates, seasons] = await Promise.all([
    getHasadSettings(db), listDrawCircles(actor, db),
    db.hasadCase.findMany({ where: { status: { in: OPEN_STATUSES }, dueAt: { lte: new Date() } }, orderBy: { dueAt: "desc" } }),
    db.hasad.findMany({
      where: { conductedAt: { gte: since }, ...(mine ? { OR: [{ reciterId: actor.id }, { studentId: { in: [...mine] } }] } : {}) },
      orderBy: { conductedAt: "desc" }, take: RECENT_MAX,
      select: { id: true, studentId: true, conductedAt: true, result: true, attemptNo: true, kind: true, stageId: true },
    }),
    db.event.findMany({
      where: { type: HASAD_RESTARTED, subjectType: "Student", createdAt: { gte: since }, ...(mine ? { subjectId: { in: [...mine] } } : {}) },
      orderBy: { createdAt: "desc" }, select: { subjectId: true, createdAt: true },
    }),
    canStartEmergency(actor, db), isManager ? getEmergencyDelegates(db) : [], isManager ? listSeasons(db) : [],
  ]);

  // من يجوز له حصاده، ومن هو معلّمه: لا يُعرض لسواهما من طلاب غيره.
  const startable = new Set<string>();
  if (examiner) for (const id of new Set(open.map((c) => c.studentId))) if (await canExamine({ examinerUserId: actor.id, studentId: id }, db)) startable.add(id);
  const seen = open.filter((c) => isManager || startable.has(c.studentId) || mine!.has(c.studentId));

  const [who, stages, labels, attempts, approvals] = await Promise.all([
    namesOf([...new Set([...seen, ...recent, ...restarts.map((r) => ({ studentId: r.subjectId }))].map((r) => r.studentId))], db),
    db.stage.findMany({ where: { id: { in: [...new Set(recent.map((r) => r.stageId))] } }, select: { id: true, nameAr: true } }),
    caseLabels(seen, db),
    db.hasadAttempt.findMany({ where: { caseId: { in: seen.map((c) => c.id) } }, select: { caseId: true, status: true, position: true, steps: true } }),
    isManager && seen.some((c) => c.status === HasadCaseStatus.AWAITING_APPROVAL)
      ? db.approval.findMany({ where: { kind: ApprovalKind.STAGE_TRANSITION, status: ApprovalStatus.PENDING }, select: { id: true, payload: true } })
      : [],
  ]);
  const stageName = new Map(stages.map((x) => [x.id, x.nameAr]));
  const approvalOf = new Map(approvals.map((a) => [(a.payload as { caseId?: string } | null)?.caseId, a.id]));
  const today = makkahDayDate(new Date());

  const due = seen.flatMap((c): HasadCaseRow[] => {
    const s = who.get(c.studentId);
    if (!s) return [];
    const mineAttempts = attempts.filter((a) => a.caseId === c.id);
    const live = mineAttempts.find((a) => a.status === HasadAttemptStatus.IN_PROGRESS);
    const waits = c.status === HasadCaseStatus.AWAITING_APPROVAL;
    return [{
      id: c.id, studentId: c.studentId, ...s, kind: c.kind as CaseKind, label: labels.get(c.id) ?? null, attemptNo: c.attempts + 1, dueOn: makkahDayDate(c.dueAt),
      absences: c.absences, absentToday: c.lastAbsentOn?.toISOString().slice(0, 10) === today,
      progress: live ? { done: live.position, total: (live.steps as unknown[]).length } : null,
      approvalId: waits ? approvalOf.get(c.id) ?? "" : null,
      canStart: !waits && startable.has(c.studentId), canCancel: isManager && !waits && mineAttempts.length === 0,
    }];
  });

  return {
    settings, isManager, canEmergency, delegates, circles, seasons,
    due: newestFirst(due, (d) => d.dueOn),
    recent: recent.flatMap((r) => {
      const s = who.get(r.studentId);
      return s && r.result ? [{ id: r.id, ...s, kind: r.kind, label: stageName.get(r.stageId) ?? "", on: makkahDayDate(r.conductedAt!), rank: r.result, attemptNo: r.attemptNo }] : [];
    }),
    letters: restarts.flatMap((r) => { const s = who.get(r.subjectId); return s ? [{ studentId: r.subjectId, ...s, on: makkahDayDate(r.createdAt) }] : []; }),
  };
}

async function ownStudents(teacherId: string, db: PrismaClient): Promise<string[]> {
  const rows = await db.enrollment.findMany({
    where: { ...enrolledIn("circles"), circle: { teachers: { some: { teacherId, endedAt: null } } } },
    select: { studentId: true },
  });
  return [...new Set(rows.map((r) => r.studentId))];
}

/** عدد من ينتظر هذا المختبِر (للوحته). */
export async function countDueFor(examinerId: string, db: PrismaClient = prisma): Promise<number> {
  const rows = await db.hasadCase.findMany({ where: { status: HasadCaseStatus.DUE, dueAt: { lte: new Date() }, kind: { in: [...CASE_KINDS] as HasadType[] } }, select: { studentId: true } });
  let n = 0;
  for (const r of rows) if (await canExamine({ examinerUserId: examinerId, studentId: r.studentId }, db)) n++;
  return n;
}
