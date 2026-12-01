import { Role } from "@prisma/client";

import { listConsentsForEvent, busList, eventStats, listGuardiansForEventV2 } from "@/server/event-consent";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/events/admin?eventMetaId=<id>           → قائمة الموافقات الكاملة
// GET /api/events/admin?eventMetaId=<id>&bus=1     → قائمة الحافلة (الموافقون فقط)
// GET /api/events/admin?eventMetaId=<id>&stats=1   → ملخّص الحالة

export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const url = new URL(req.url);
    const eventMetaId = url.searchParams.get("eventMetaId") ?? "";
    if (!eventMetaId) return Response.json({ error: "eventMetaId مطلوب" }, { status: 400 });

    if (url.searchParams.get("invites") === "1") {
      const rows = await listGuardiansForEventV2(actor.id, eventMetaId);
      return Response.json({ rows });
    }
    if (url.searchParams.get("bus") === "1") {
      const list = await busList(actor.id, eventMetaId);
      return Response.json({ list });
    }
    if (url.searchParams.get("stats") === "1") {
      const stats = await eventStats(actor.id, eventMetaId);
      return Response.json(stats);
    }
    const consents = await listConsentsForEvent(actor.id, eventMetaId);
    return Response.json({ consents });
  } catch (e) {
    return errorResponse(e);
  }
}
