import { ApprovalStatus, ProgressState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { decideStageTransition, listPendingStageTransitions } from "../stage-transition";
import { ValidationError } from "../errors";
import { hasadWorld } from "../testing/hasad";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// طالبٌ أتمّ المرحلة الأولى (بحزبيها) واستحقّ حصادها.
async function atStage() {
  const s = await hasadWorld();
  await s.hifz(5, 78, 114, 6);
  return { ...s, caseId: (await s.openCaseOf()).id };
}
async function passed() {
  const s = await atStage();
  await s.harvest(s.caseId);
  const approval = await prisma.approval.findFirstOrThrow({ where: { kind: "STAGE_TRANSITION" } });
  return { ...s, approvalId: approval.id, approval };
}

describe("اعتماد المدير + الانتقال (الحكم 7 والحكم 10)", () => {
  it("نجاح الحصاد ⟵ اقتراح STAGE_TRANSITION معلَّق، ولا انتقال بعد", async () => {
    const s = await passed();
    expect(s.approval.status).toBe(ApprovalStatus.PENDING);
    expect(s.approval.payload).toMatchObject({ studentId: s.student, mainStageId: s.main.id, finalRank: "EXCELLENT", caseId: s.caseId });
    expect(await s.state(s.main.id)).toBeNull();
    expect(await prisma.stageExam.findFirstOrThrow()).toMatchObject({ mainStageId: s.main.id, status: "PASSED", hizbCount: 2, plannedSessions: 1 });
  });

  it("اعتماد المدير ⟵ ينتقل (المرحلة الأصلية COMPLETED)، ولا يُبتّ مرّتين", async () => {
    const s = await passed();
    const res = await decideStageTransition({ approvalId: s.approvalId, decidedBy: s.manager.id, decision: "APPROVED" }, prisma);
    expect(res.transitioned).toBe(true);
    expect(await s.state(s.main.id)).toBe(ProgressState.COMPLETED);
    expect((await prisma.approval.findUniqueOrThrow({ where: { id: s.approvalId } })).status).toBe(ApprovalStatus.APPROVED);
    expect(await prisma.event.count({ where: { type: "MAIN_STAGE_TRANSITION" } })).toBe(1);
    await expect(decideStageTransition({ approvalId: s.approvalId, decidedBy: s.manager.id, decision: "APPROVED" }, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("الرفض ⟵ المرحلة لا تُتمّ، ولا يكون بلا سبب", async () => {
    const s = await passed();
    await expect(decideStageTransition({ approvalId: s.approvalId, decidedBy: s.manager.id, decision: "REJECTED" }, prisma)).rejects.toBeInstanceOf(ValidationError);
    const res = await decideStageTransition({ approvalId: s.approvalId, decidedBy: s.manager.id, decision: "REJECTED", note: "يعيد الحزب الأخير" }, prisma);
    expect(res.transitioned).toBe(false);
    expect(await s.state(s.main.id)).toBeNull();
  });

  it("اللوحة: تعرض الاقتراح المعلَّق للمدير", async () => {
    await passed();
    const pending = await listPendingStageTransitions(prisma);
    expect(pending).toHaveLength(1);
    expect(pending[0].mainStageLabel).toBe("الأصلية الأولى");
    expect(pending[0].finalRank).toBe("EXCELLENT");
  });

  it("الراسب: لا اقتراح، ويبقى مستحقّاً لمحاولته الثانية", async () => {
    const s = await atStage();
    expect(await s.harvest(s.caseId, 6)).toMatchObject({ rank: "FAIL", next: "RETRY" });
    expect(await prisma.approval.count()).toBe(0);
    expect(await prisma.stageExam.findFirstOrThrow()).toMatchObject({ status: "FAILED" });
    expect(await s.openCaseOf()).toMatchObject({ id: s.caseId, status: "DUE", attempts: 1 });
  });
});
