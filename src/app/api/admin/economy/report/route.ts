import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { getPointsReality } from "@/server/points-reality";

export const dynamic = "force-dynamic";

// GET /api/admin/economy/report — «واقع النقاط»: للإدارة وحدها، قراءةٌ فقط.
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await getPointsReality(actor.id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
