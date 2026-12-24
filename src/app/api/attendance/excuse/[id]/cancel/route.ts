import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { cancelLeave } from "@/server/leave";

// POST /api/attendance/excuse/[id]/cancel — إلغاء ما بقي من الاستئذان: الوليّ أو الطالب، أو من يعتمده.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAuth(req);
    await cancelLeave({ approvalId: (await ctx.params).id, actorId: actor.id });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
