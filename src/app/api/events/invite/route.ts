import { Role } from "@prisma/client";

import { getOrCreateInvite, resolveInvite, markInviteSent } from "@/server/event-consent";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// POST /api/events/invite         → ينشئ رابط دعوة (الإدارة)
// GET  /api/events/invite?t=<tok> → يتحقّق ويحلّ الرابط (عام)

export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const { guardianUserId, eventMetaId } = (await req.json()) as { guardianUserId: string; eventMetaId: string };
    const result = await getOrCreateInvite(actor.id, guardianUserId, eventMetaId);
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

// PATCH /api/events/invite   → يُسجّل إرسال الدعوة (sentAt)
export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const { token } = (await req.json()) as { token: string };
    await markInviteSent(actor.id, token);
    return Response.json({ ok: true });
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
