import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { familyOf } from "@/server/family";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/guardian/family — أبناء هذا الوليّ وحدهم في ملخّصٍ واحد.
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.GUARDIAN, Role.SUPER_ADMIN]);
    return Response.json({ children: await familyOf(actor.id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
