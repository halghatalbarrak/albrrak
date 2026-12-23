import { Role } from "@prisma/client";
import { RESTART_OPTIONS } from "@/lib/hasad-rating";
import { recordStageExam, type HizbExamInput } from "@/server/stage-exam";
import { assertReadyForStageExam } from "@/server/stage-exam-leave";
import { parseDecision, parseFindings } from "@/server/hasad";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// POST /api/students/[id]/stage-exam — المختبِر المحايد يسجّل حصاد المرحلة على كامل المحفوظ
// (حزبًا حزبًا: أخطاء + ترددات) بالقرار الإلزاميّ (§١٤). البوّابة المطلقة (assertReadyForStageExam)
// قبل recordStageExam (لا اختبار قبل انقضاء الإجازة، ولا لمن له اقتراح معلّق). الحياد داخله.
// المختبِر = هويّة الفاعل (لا من الجسم). أدوار: المُسمِّع/المدير/المشرف.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, [Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    const { id } = await ctx.params;
    const b = (await req.json()) as Record<string, unknown>;
    if (typeof b.mainStageId !== "string") throw verr("parentStageRequired");
    if (typeof b.startedOn !== "string") throw verr("startDateRequired");
    if (!Array.isArray(b.hizbs) || b.hizbs.length === 0) throw verr("hizbListRequired");
    const hizbs: HizbExamInput[] = b.hizbs.map((raw) => {
      const h = raw as Record<string, unknown>;
      if (typeof h.stageId !== "string") throw verr("hizbWithoutStage");
      return { stageId: h.stageId, ...parseFindings(h) };
    });
    const decision = parseDecision(b, RESTART_OPTIONS.STAGE);

    await assertReadyForStageExam({ studentId: id, mainStageId: b.mainStageId });
    const outcome = await recordStageExam({
      studentId: id, mainStageId: b.mainStageId, examinerId: actor.id, startedOn: b.startedOn, hizbs, decision,
    });
    return Response.json(outcome, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
