import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { updateNote } from "@/server/notes";

const STAFF = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// PATCH /api/notes/:id
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, STAFF);
    const { id } = await params;
    const payload = (await req.json()) as { body?: string; status?: string; guardianBody?: string };
    const updated = await updateNote(actor.id, actor.roles, id, payload);
    if (!updated) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json({ note: updated });
  } catch (e) {
    return errorResponse(e);
  }
}
