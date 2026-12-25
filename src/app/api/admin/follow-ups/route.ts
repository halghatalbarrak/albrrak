import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { markFollowed, undoFollowed } from "@/server/follow-up-done";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

const ALLOWED: Role[] = [Role.SUPER_ADMIN, Role.TECH_ADMIN, Role.CIRCLE_MANAGER, Role.TEACHER];

// POST /api/admin/follow-ups { studentId, note? } — «تمت المتابعة». المعلّم لطلابه وحدهم.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, ALLOWED);
    const body = (await req.json().catch(() => null)) as { studentId?: unknown; note?: unknown } | null;
    return Response.json(await markFollowed(actor, body ?? {}));
  } catch (e) {
    return errorResponse(e);
  }
}

// DELETE /api/admin/follow-ups?id= — التراجع (بتاريخٍ لا بحذف).
export async function DELETE(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, ALLOWED);
    await undoFollowed(actor, new URL(req.url).searchParams.get("id"));
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
