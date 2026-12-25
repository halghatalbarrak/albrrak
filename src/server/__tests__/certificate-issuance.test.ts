import {
  CertificateTemplate,
  ProgramKey,
  StageKind,
} from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { completeChapter } from "../civil-base";
import { propose } from "../approval";
import { decideStageTransition } from "../stage-transition";
import { createProgram, createStudent } from "../testing/factories";
import { hasadWorld } from "../testing/hasad";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// ═══════════════ MAIN_STAGE — شهادة إتمام المرحلة الأصلية (الحكم ٧) ═══════════════

async function passExam() {
  const s = await hasadWorld();
  await s.hifz(5, 78, 114, 6);
  await s.harvest((await s.openCaseOf()).id);
  return { ...s, approvalId: (await prisma.approval.findFirstOrThrow({ where: { kind: "STAGE_TRANSITION" } })).id };
}

describe("شهادة المرحلة الأصلية (MAIN_STAGE) — تُصدَر باعتماد المدير", () => {
  it("الاعتماد ⟵ شهادة MAIN_STAGE واحدة، بـ stageId والتميّز من finalRank", async () => {
    const s = await passExam();
    await decideStageTransition(
      { approvalId: s.approvalId, decidedBy: s.manager.id, decision: "APPROVED" },
      prisma,
    );

    const certs = await prisma.certificate.findMany({ where: { studentId: s.student, template: CertificateTemplate.MAIN_STAGE } });
    expect(certs).toHaveLength(1);
    expect(certs[0].stageId).toBe(s.main.id);
    expect(certs[0].isExcellent).toBe(true); // تسميعٌ نظيف ⟵ EXCELLENT
    expect(certs[0].verifyToken.length).toBeGreaterThanOrEqual(16);
    expect(certs[0].revokedAt).toBeNull();
  });

  it("الرفض ⟵ لا شهادة", async () => {
    const s = await passExam();
    await decideStageTransition(
      { approvalId: s.approvalId, decidedBy: s.manager.id, decision: "REJECTED", note: "يعيد الحزب الأخير" },
      prisma,
    );
    expect(await prisma.certificate.count({ where: { studentId: s.student } })).toBe(0);
  });

  it("لا تكرار: إعادة الاعتماد لمرحلةٍ لها شهادة ⟵ تبقى واحدة", async () => {
    const s = await passExam();
    await decideStageTransition({ approvalId: s.approvalId, decidedBy: s.manager.id, decision: "APPROVED" }, prisma);

    // اقتراحٌ ثانٍ لنفس المرحلة (اختبارٌ لاحق) ⟵ اعتماد ثانٍ لا يُنشئ شهادةً جديدة.
    const { id: approvalId } = await propose({
      kind: "STAGE_TRANSITION", subjectType: "StageExam", subjectId: "later", proposedBy: s.reciter.id,
      payload: { studentId: s.student, mainStageId: s.main.id, finalRank: "PASS" },
    }, prisma);
    await decideStageTransition({ approvalId, decidedBy: s.manager.id, decision: "APPROVED" }, prisma);

    expect(await prisma.certificate.count({ where: { studentId: s.student, template: CertificateTemplate.MAIN_STAGE, stageId: s.main.id } })).toBe(1);
  });
});

// ═══════════════ QAIDAH — شهادة القاعدة المدنية عند إتمام كلّ الأبواب ═══════════════

const CHAPTER_WEIGHTS = [8, 14, 8, 8, 10, 4, 4, 4, 4, 4, 8, 8, 3]; // الإجمالي ٨٧

async function seedChapters(programId: string) {
  const chapters = [];
  for (let i = 0; i < CHAPTER_WEIGHTS.length; i++) {
    chapters.push(
      await prisma.stage.create({
        data: { programId, kind: StageKind.CHAPTER, ordinal: i + 1, nameAr: `الباب ${i + 1}`, weight: CHAPTER_WEIGHTS[i] },
      }),
    );
  }
  return chapters;
}

describe("شهادة القاعدة المدنية (QAIDAH) — عند إتمام كلّ الأبواب", () => {
  it("إتمام كلّ الأبواب ⟵ شهادة QAIDAH واحدة", async () => {
    const program = await createProgram(prisma, ProgramKey.QAIDAH_MADANIYYAH);
    const chapters = await seedChapters(program.id);
    const { student } = await createStudent(prisma);

    for (const ch of chapters) {
      await completeChapter({ studentId: student.id, chapterStageId: ch.id, actorId: student.userId }, prisma);
    }

    const certs = await prisma.certificate.findMany({ where: { studentId: student.id, template: CertificateTemplate.QAIDAH } });
    expect(certs).toHaveLength(1);
    expect(certs[0].verifyToken.length).toBeGreaterThanOrEqual(16);
    expect(certs[0].revokedAt).toBeNull();
  });

  it("قبل إتمام آخر باب ⟵ لا شهادة بعد", async () => {
    const program = await createProgram(prisma, ProgramKey.QAIDAH_MADANIYYAH);
    const chapters = await seedChapters(program.id);
    const { student } = await createStudent(prisma);

    for (const ch of chapters.slice(0, -1)) {
      await completeChapter({ studentId: student.id, chapterStageId: ch.id, actorId: student.userId }, prisma);
    }
    expect(await prisma.certificate.count({ where: { studentId: student.id } })).toBe(0);
  });

  it("لا تكرار: إعادة إتمام بابٍ بعد الاكتمال ⟵ تبقى شهادةً واحدة", async () => {
    const program = await createProgram(prisma, ProgramKey.QAIDAH_MADANIYYAH);
    const chapters = await seedChapters(program.id);
    const { student } = await createStudent(prisma);

    for (const ch of chapters) {
      await completeChapter({ studentId: student.id, chapterStageId: ch.id, actorId: student.userId }, prisma);
    }
    // إعادة وسمِ بابٍ مكتمل ⟵ لا شهادة ثانية.
    await completeChapter({ studentId: student.id, chapterStageId: chapters[0].id, actorId: student.userId }, prisma);

    expect(await prisma.certificate.count({ where: { studentId: student.id, template: CertificateTemplate.QAIDAH } })).toBe(1);
  });
});
