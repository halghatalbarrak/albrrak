import { Role } from "@prisma/client";

import { generateInvite, resolveInvite } from "@/server/event-consent";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// POST /api/events/invite         → ينشئ رابط دعوة (الإدارة)
// GET  /api/events/invite?t=<tok> → يتحقّق ويحلّ الرابط (عام)

export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const { guardianUserId, eventMetaId } = (await req.json()) as { guardianUserId: string; eventMetaId: string };
    const result = await generateInvite(actor.id, guardianUserId, eventMetaId);
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function GET(req: Request) {
  try {
    const token = new URL(req.url).searchParams.get("t") ?? "";
    const result = await resolveInvite(token);
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
