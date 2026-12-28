import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { readContact, saveContact } from "@/server/contact";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// /api/admin/contact — رقم التواصل على صور النشر. للإدارة وحدها.
const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

export async function GET(req: Request): Promise<Response> {
  try {
    await requireRoles(req, MANAGER);
    return Response.json({ phone: await readContact() });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json({ phone: await saveContact(actor.id, ((await req.json()) as { phone?: unknown }).phone) });
  } catch (e) {
    return errorResponse(e);
  }
}
