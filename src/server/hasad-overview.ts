import { enrolledIn, studentIn } from "./admin-modes";
import { ApprovalKind, ApprovalStatus, ProgramKey, ProgressState, Role, StageKind, type PrismaClient } from "@prisma/client";

import type { HasadSettings } from "@/lib/hasad-rating";
import { prisma } from "@/lib/prisma";
import { getHizbFaces, listReadyForHasad } from "./hasad";
import { HASAD_EXAMINERS, isHasadManager, listDrawCircles } from "./hasad-draw";
import { getHasadSettings } from "./hasad-settings";
import { listOnLeaveForStaff, listReadyForStageExam } from "./stage-exam-leave";
import { newestFirst } from "@/lib/date-order";

// بيانات صفحة الحصاد (§١٤) في نداءٍ واحد، بحسب الدور: المختبِر والمدير يبدآن حصاد من يجوز لهما،
// والمعلّم يتابع طلابه ونتائجهم ولا يحصدهم (assertCanExamine).

const RECENT_DAYS = 14;
const RECENT_MAX = 30;

export interface HasadAutoRow { studentId: string; name: string; circle: string; stageId: string; stageLabel: string; readyAt: string; canStart: boolean }
export interface HasadStageRow {
  studentId: string; name: string; circle: string; mainStageId: string; label: string;
  state: "READY" | "LEAVE" | "PENDING"; endsOn: string | null; canStart: boolean; canDefer: boolean;
}
export interface HasadRecentRow { id: string; name: string; circle: string; label: string; at: string; rank: string; decision: string | null }
export interface HasadOverview {
  settings: HasadSettings;
  isManager: boolean;
  auto: HasadAutoRow[];
  stage: HasadStageRow[];
  recent: HasadRecentRow[];
  circles: { id: string; name: string }[];
}

export async function getHasadOverview(actor: { id: string; roles: Role[] }, db: PrismaClient = prisma): Promise<HasadOverview> {
  const isManager = isHasadManager(actor);
  const examiner = actor.roles.some((r) => HASAD_EXAMINERS.includes(r));
  const mine = isManager ? null : await ownStudents(actor.id, db);

  const [settings, circles, canAuto, canStage, leaves, waiting, pending, recent] = await Promise.all([
    getHasadSettings(db),
    listDrawCircles(actor, db),
    examiner ? listReadyForHasad(actor.id, db) : [],
    examiner ? listReadyForStageExam(actor.id, db) : [],
    listOnLeaveForStaff({ userId: actor.id, roles: actor.roles }, db),
    // من ينتظر ولا يجوز لهذا المستخدم حصاده: يراه المدير، والمعلّم في طلابه.
    db.stageProgress.findMany({
      where: {
        state: ProgressState.AWAITING_HASAD, readyDeclaredAt: { not: null }, stage: { kind: StageKind.SUB_STAGE, program: { key: ProgramKey.MARAQI } },
        ...(mine ? { studentId: { in: mine } } : {}),
      },
      select: { studentId: true, readyDeclaredAt: true, stage: { select: { id: true, nameAr: true } } },
    }),
    db.approval.findMany({ where: { kind: ApprovalKind.STAGE_TRANSITION, status: ApprovalStatus.PENDING }, select: { payload: true } }),
    db.hasad.findMany({
      where: {
        conductedAt: { gte: new Date(Date.now() - RECENT_DAYS * 86_400_000) },
        ...(isManager ? {} : { OR: [{ reciterId: actor.id }, { studentId: { in: mine ?? [] } }] }),
      },
      orderBy: { conductedAt: "desc" }, take: RECENT_MAX,
      select: { id: true, studentId: true, stageId: true, conductedAt: true, result: true, decision: true },
    }),
  ]);

  const pendingRows = pending
    .map((p) => (p.payload ?? {}) as { studentId?: string; mainStageId?: string })
    .filter((p): p is { studentId: string; mainStageId: string } => !!p.studentId && !!p.mainStageId && (mine === null || mine.includes(p.studentId)));

  const ids = [...new Set([...canAuto, ...canStage, ...leaves, ...waiting, ...pendingRows, ...recent].map((r) => r.studentId))];
  const [students, stages] = await Promise.all([
    db.student.findMany({
      where: { id: { in: ids }, deletedAt: null, ...studentIn("circles") },
      select: { id: true, user: { select: { nameAsInId: true } }, enrollments: { where: { endedAt: null }, select: { circle: { select: { nameAr: true } } } } },
    }),
    db.stage.findMany({ where: { id: { in: [...recent.map((r) => r.stageId), ...pendingRows.map((p) => p.mainStageId)] } }, select: { id: true, nameAr: true } }),
  ]);
  const who = new Map(students.map((s) => [s.id, { name: s.user.nameAsInId, circle: s.enrollments.find((e) => e.circle)?.circle?.nameAr ?? "—" }]));
  const label = new Map(stages.map((s) => [s.id, s.nameAr]));
  const startable = new Set(canAuto.map((r) => `${r.studentId}:${r.stageId}`));

  const auto = new Map<string, HasadAutoRow>();
  for (const r of [
    ...canAuto,
    ...waiting.map((w) => ({ studentId: w.studentId, stageId: w.stage.id, stageLabel: w.stage.nameAr, readyAt: w.readyDeclaredAt!.toISOString() })),
  ]) {
    const s = who.get(r.studentId), key = `${r.studentId}:${r.stageId}`;
    if (s) auto.set(key, { studentId: r.studentId, ...s, stageId: r.stageId, stageLabel: r.stageLabel, readyAt: r.readyAt, canStart: startable.has(key) });
  }

  const stage: HasadStageRow[] = [
    ...canStage.map((r) => ({ studentId: r.studentId, mainStageId: r.mainStageId, label: r.mainStageLabel, state: "READY" as const, endsOn: null, canStart: true, canDefer: false })),
    ...pendingRows.map((p) => ({ ...p, label: label.get(p.mainStageId) ?? "—", state: "PENDING" as const, endsOn: null, canStart: false, canDefer: false })),
    ...leaves.map((l) => ({ studentId: l.studentId, mainStageId: l.mainStageId, label: l.mainStageLabel, state: "LEAVE" as const, endsOn: l.effectiveEndsOn, canStart: false, canDefer: l.canDefer })),
  ].flatMap((r) => { const s = who.get(r.studentId); return s ? [{ ...r, ...s }] : []; });

  return {
    settings, isManager, circles, stage,
    auto: newestFirst([...auto.values()], (a) => a.readyAt),
    recent: recent.flatMap((r) => {
      const s = who.get(r.studentId);
      return s && r.result ? [{ id: r.id, ...s, label: label.get(r.stageId) ?? "—", at: r.conductedAt!.toISOString(), rank: r.result, decision: r.decision }] : [];
    }),
  };
}

async function ownStudents(teacherId: string, db: PrismaClient): Promise<string[]> {
  const rows = await db.enrollment.findMany({
    where: { ...enrolledIn("circles"), circle: { teachers: { some: { teacherId, endedAt: null } } } },
    select: { studentId: true },
  });
  return [...new Set(rows.map((r) => r.studentId))];
}

/** أحزاب حصاد المرحلة بأوجهها — كامل المحفوظ، بترتيب الحفظ. */
export async function getStageFaces(actorId: string, studentId: string, mainStageId: string, db: PrismaClient = prisma) {
  const row = (await listReadyForStageExam(actorId, db)).find((r) => r.studentId === studentId && r.mainStageId === mainStageId);
  if (!row) return [];
  return Promise.all(row.hizbs.map(async (h) => ({ stageId: h.stageId, label: h.label, pages: (await getHizbFaces(h.stageId, db)).pages })));
}
