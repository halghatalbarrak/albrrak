import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { getSponsoredKhatm } from "@/server/donor-khatm";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/donor/khatm — ختمات من يكفلهم المانح صاحب الحساب، بلا أسماء.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, [Role.DONOR]);
    return Response.json({ circles: await getSponsoredKhatm(actor.id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
