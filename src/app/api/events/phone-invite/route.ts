import { Role } from "@prisma/client";

import { getOrCreatePhoneInvite, markPhoneInviteSent } from "@/server/event-consent";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// POST /api/events/phone-invite   → ينشئ رابط دعوة بالجوال (الإدارة)
// PATCH /api/events/phone-invite  → يُسجّل إرسال الدعوة (sentAt)

export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const { phone, eventMetaId } = (await req.json()) as { phone: string; eventMetaId: string };
    if (!phone?.trim() || !eventMetaId?.trim()) {
      return Response.json({ error: "phone و eventMetaId مطلوبان" }, { status: 400 });
    }
    const result = await getOrCreatePhoneInvite(actor.id, phone, eventMetaId);
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const { token } = (await req.json()) as { token: string };
    if (!token?.trim()) return Response.json({ error: "token مطلوب" }, { status: 400 });
    await markPhoneInviteSent(actor.id, token);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
