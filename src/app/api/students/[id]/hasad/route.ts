import { Role } from "@prisma/client";
import { RESTART_OPTIONS } from "@/lib/hasad-rating";
import { parseDecision, parseFindings, recordHasad } from "@/server/hasad";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// POST /api/students/[id]/hasad — المُسمِّع يسجّل الحصاد: أخطاءً عند آياتٍ وتردّداتٍ للأوجه (الحكم ٧)،
// ومعه القرار الإلزاميّ (§١٤). قاعدة مطلقة: المُسمِّع ليس معلم الطالب (يُتحقَّق في الخادم). غير الكادر ← 403.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, [Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    const { id } = await ctx.params;
    const b = (await req.json()) as Record<string, unknown>;
    if (typeof b.stageId !== "string") throw verr("stageRequired");
    const outcome = await recordHasad({
      studentId: id, stageId: b.stageId, reciterId: actor.id,
      ...parseFindings(b), decision: parseDecision(b, RESTART_OPTIONS.AUTO),
    });
    return Response.json(outcome, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
