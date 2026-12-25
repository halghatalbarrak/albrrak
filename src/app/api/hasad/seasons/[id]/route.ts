import { Role } from "@prisma/client";
import { cancelSeason } from "@/server/hasad-open";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// DELETE /api/hasad/seasons/[id] — يُلغى الفصل لمن لم يبدأ حصاده، ويبقى سجلّه.
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await cancelSeason(actor, (await ctx.params).id));
  } catch (e) {
    return errorResponse(e);
  }
}
