import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { donorImpact } from "@/server/donor-impact";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/donor/impact — «أثر عطائك»: أرقام المدد الخمس مجموعةً، وآخر برنامج حصادٍ منشور.
export async function GET(req: Request): Promise<Response> {
  try {
    await requireRoles(req, [Role.DONOR, Role.SUPER_ADMIN]);
    return Response.json(await donorImpact(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
