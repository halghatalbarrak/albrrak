import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { getAdminHome } from "@/server/admin-home";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/admin/home — أقسام رئيسيّة الإدارة. للإدارة وحدها (غيرها ٤٠٣).
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.TECH_ADMIN, Role.CIRCLE_MANAGER]);
    return Response.json(await getAdminHome(actor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
