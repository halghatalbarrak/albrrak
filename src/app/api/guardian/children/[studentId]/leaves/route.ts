import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listLeaves } from "@/server/leave";

// GET /api/guardian/children/[studentId]/leaves — استئذانات الابن (وليّه أو هو نفسه).
export async function GET(req: Request, ctx: { params: Promise<{ studentId: string }> }) {
  try {
    const actor = await requireAuth(req);
    return Response.json({ leaves: await listLeaves(actor.id, (await ctx.params).studentId) });
  } catch (e) {
    return errorResponse(e);
  }
}
