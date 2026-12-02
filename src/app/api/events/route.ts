import { Role } from "@prisma/client";

import { listEventsAdmin, listEventsPublished, createEvent, publishEvent, updateEventCircles, updateEvent } from "@/server/event-consent";
import { requireRoles, requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { AuthenticationError, AuthorizationError } from "@/server/errors";

// GET   /api/events                    → قائمة الأحداث (للإدارة: كلّها؛ للآخرين: المنشورة)
// POST  /api/events                    → ينشئ حدثًا جديدًا (الإدارة فقط)
// POST  /api/events?publish=<id>       → ينشر الحدث
// PATCH /api/events?circles=<id>       → يُحدِّث الحلقات المستهدفة

export async function GET(req: Request) {
  try {
    let events;
    try {
      const actor = await requireAuth(req);
      const isAdmin = actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER);
      events = isAdmin ? await listEventsAdmin(actor.id) : await listEventsPublished();
    } catch (e) {
      if (e instanceof AuthenticationError || e instanceof AuthorizationError) {
        events = await listEventsPublished();
      } else {
        throw e;
      }
    }
    return Response.json({ events });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const url = new URL(req.url);
    const publishId = url.searchParams.get("publish");
    if (publishId) {
      await publishEvent(actor.id, publishId);
      return Response.json({ ok: true });
    }
    const body = (await req.json()) as Parameters<typeof createEvent>[1];
    const result = await createEvent(actor.id, {
      ...body,
      departureAt: new Date(body.departureAt),
      returnAt: body.returnAt ? new Date(body.returnAt) : null,
      consentDeadline: new Date(body.consentDeadline),
    });
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const url = new URL(req.url);
    // ?circles=<id> → تحديث الحلقات فقط (للتوافق مع الكود القديم)
    const circlesId = url.searchParams.get("circles");
    if (circlesId) {
      const { targetCircleIds } = (await req.json()) as { targetCircleIds: string[] };
      await updateEventCircles(actor.id, circlesId, targetCircleIds ?? []);
      return Response.json({ ok: true });
    }
    // ?event=<id> → تحديث كامل لبيانات الحدث
    const eventId = url.searchParams.get("event");
    if (!eventId) return Response.json({ error: "missing event or circles param" }, { status: 400 });
    const body = (await req.json()) as Omit<Parameters<typeof updateEvent>[2], "departureAt" | "returnAt" | "consentDeadline"> & { departureAt?: string; returnAt?: string | null; consentDeadline?: string };
    await updateEvent(actor.id, eventId, {
      ...body,
      departureAt: body.departureAt ? new Date(body.departureAt) : undefined,
      returnAt: "returnAt" in body ? (body.returnAt ? new Date(body.returnAt) : null) : undefined,
      consentDeadline: body.consentDeadline ? new Date(body.consentDeadline) : undefined,
    });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
