import type { HasadType, Prisma } from "@prisma/client";

import { makkahDayDate } from "@/lib/muddakir";
import type { Bounds } from "./hasad-scope";
import { addMarks, readPos } from "./mushaf-mark-store";
import { emitEvent } from "./events";
import { verr } from "./errors";

// ═══════════════ سجلّ الحصاد (الحكمان ٧ و١٠) ═══════════════
//
// يكتب نتيجة الحصاد بأخطائه وتردّداته، فتدخل خريطة الضعف والمصحف. مشتركٌ بين الأنواع كلّها.
// والمرتبة من المحرّك النقيّ (hasad-grading)؛ والاستحقاق والمحاولات في hasad-cases.

// أخطاء القراءة تُسجَّل بصفحتها (= وجهها) ونوعها، وعند آيةٍ بعينها (تغذّي تقرير المعلّم/الحكم ٥).
export interface HasadErrorInput {
  pageNo: number; // = رقم الوجه (صفحة مصحف المدينة)
  errorType: "WORD" | "LETTER" | "FORGOTTEN_AYAH";
  surah?: number;
  ayah?: number;
  word?: number; // موضعه على المصحف إن ظُلِّل (0 = الآية كلّها)
}

/** تردّدٌ منسوبٌ لوجهٍ (صفحة). */
export interface HasadHesitationInput {
  faceNo: number;
  surah?: number; // موضعه على المصحف إن ظُلِّل
  ayah?: number;
  word?: number;
}

export interface HasadOutcome {
  hasadId: string;
  rank: "EXCELLENT" | "PASS" | "FAIL"; // تميّز/اجتياز/رسوب
  totalErrors: number; // المباشر + الناتج عن التردّد
  directErrors: number;
  hesitationErrors: number;
  attemptNo: number;
}

const ERROR_TYPES = ["WORD", "LETTER", "FORGOTTEN_AYAH"];

/** يقرأ الأخطاء والتردّدات من جسم الطلب. كلّ خطأٍ بآيته (MARAQI_RULES «شاشة الحصاد»). */
export function parseFindings(b: { errors?: unknown; hesitations?: unknown }): { errors: HasadErrorInput[]; hesitations: HasadHesitationInput[] } {
  if (!Array.isArray(b.errors)) throw verr("hasadErrorsListRequired");
  const errors = (b.errors as Partial<HasadErrorInput>[]).map((e) => {
    if (typeof e?.pageNo !== "number" || typeof e.errorType !== "string") throw verr("invalidErrorNeedsPageType");
    if (!ERROR_TYPES.includes(e.errorType)) throw verr("hasadUnknownErrorType");
    if (!Number.isInteger(e.surah) || !Number.isInteger(e.ayah)) throw verr("hasadErrorNeedsAyah");
    return { pageNo: e.pageNo, errorType: e.errorType, surah: e.surah, ayah: e.ayah, word: e.word };
  });
  const hesitations = (Array.isArray(b.hesitations) ? (b.hesitations as Partial<HasadHesitationInput>[]) : []).map((h) => {
    if (typeof h?.faceNo !== "number") throw verr("invalidHesitationNeedsFace");
    return h.surah === undefined ? { faceNo: h.faceNo } : { faceNo: h.faceNo, ...readPos(h) };
  });
  return { errors, hesitations };
}

export interface SaveHasadArgs {
  studentId: string;
  stageId: string;
  reciterId: string;
  kind: HasadType;
  range: Bounds;
  rank: "EXCELLENT" | "PASS" | "FAIL";
  totalErrors: number;
  errors: HasadErrorInput[];
  hesitations: HasadHesitationInput[];
  /** المحاولة من ثلاث؛ وللقرعة ترتيبُ حصادها. */
  attemptNo?: number;
  lotId?: string; // حصاد القرعة
  caseId?: string; // استحقاق الأنواع الأربعة
}

/** يكتب سجلّ الحصاد بأخطائه وتردّداته وحدثه. */
export async function saveHasad(tx: Prisma.TransactionClient, a: SaveHasadArgs): Promise<{ hasadId: string; attemptNo: number }> {
  const attemptNo = a.attemptNo ?? (await tx.hasad.count({ where: { studentId: a.studentId, stageId: a.stageId, kind: a.kind } })) + 1;
  const hasad = await tx.hasad.create({
    data: {
      studentId: a.studentId,
      stageId: a.stageId,
      reciterId: a.reciterId,
      conductedAt: new Date(),
      ...a.range,
      result: a.rank,
      attemptNo,
      kind: a.kind,
      pageErrors: { create: a.errors.map((e) => ({ pageNo: e.pageNo, errorType: e.errorType, surah: e.surah, ayah: e.ayah })) },
    },
    select: { id: true },
  });
  if (a.hesitations.length > 0) {
    await tx.hasadHesitation.createMany({ data: a.hesitations.map((h) => ({ hasadId: hasad.id, faceNo: h.faceNo })) });
  }
  await addMarks(tx, {
    studentId: a.studentId, source: "HASAD", refId: hasad.id, date: makkahDayDate(new Date()), recordedBy: a.reciterId,
    marks: [
      ...a.errors.filter((e) => e.surah && e.ayah).map((e) => ({ ...readPos(e), kind: "ERROR" as const })),
      ...a.hesitations.filter((h) => h.surah).map((h) => ({ ...readPos(h), kind: "HESITATION" as const })),
    ],
  });
  await emitEvent(tx, {
    type: "HASAD_RECORDED",
    subjectType: "Student",
    subjectId: a.studentId,
    actorId: a.reciterId,
    payload: {
      stageId: a.stageId, rank: a.rank, totalErrors: a.totalErrors, attemptNo, kind: a.kind, hasadId: hasad.id,
      ...(a.caseId ? { caseId: a.caseId } : {}), ...(a.lotId ? { lotId: a.lotId } : {}),
    },
  });
  return { hasadId: hasad.id, attemptNo };
}
