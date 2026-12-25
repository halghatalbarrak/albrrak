import { ApprovalKind, ProgressState, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { hasadWorld } from "../testing/hasad";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// الحكم ٧ والحكم ١٠: انتقال الحزب تلقائيٌّ بنجاح حصاده بلا اعتماد. والمرحلة والتخرّج باعتماد الإدارة وحده.

async function atHasad() {
  const s = await hasadWorld();
  await s.hifz(5, 87, 114, 6);
  return { ...s, caseId: (await s.openCaseOf()).id };
}

describe("انتقال الحزب (الحكم 7) — تلقائيٌّ بلا اعتماد", () => {
  it("نجاح حصاد الحزب ← يُتمّه (COMPLETED) بلا أيّ اعتماد", async () => {
    const s = await atHasad();
    await s.harvest(s.caseId);
    expect(await s.state(s.h60.id)).toBe(ProgressState.COMPLETED);
    expect(await prisma.approval.count({ where: { kind: { in: [ApprovalKind.SUBSTAGE_TRANSITION, ApprovalKind.STAGE_TRANSITION] } } })).toBe(0);
    expect(await prisma.event.count({ where: { type: "SUBSTAGE_TRANSITION" } })).toBe(1);
  });

  it("رسوب الحصاد ← لا انتقال (يبقى بانتظار الحصاد)", async () => {
    const s = await atHasad();
    await s.harvest(s.caseId, 6); // ستّة أخطاء على الحزب ← رسوب
    expect(await s.state(s.h60.id)).toBe(ProgressState.AWAITING_HASAD);
  });

  it("المرحلة الأصلية لا تنتقل ولا تخرّجَ تلقائيًّا", async () => {
    const s = await atHasad();
    await s.harvest(s.caseId);
    expect(await s.state(s.main.id)).toBeNull();
    expect((await prisma.student.findUniqueOrThrow({ where: { id: s.student } })).state).toBe(StudentState.IN_MARAQI);
  });
});
