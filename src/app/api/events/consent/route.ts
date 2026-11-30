import { Role } from "@prisma/client";

import { submitConsent } from "@/server/event-consent";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// POST /api/events/consent → يسجّل موافقة وليّ الأمر (أو رفضه)

export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.GUARDIAN]);
    const body = (await req.json()) as Parameters<typeof submitConsent>[1];
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? undefined;
    const result = await submitConsent(actor.id, { ...body, ip });
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
