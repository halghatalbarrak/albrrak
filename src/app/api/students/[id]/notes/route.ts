import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { getStudentNotes, createStudentNote } from "@/server/notes";

const STAFF = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
const ALL_ROLES = [...STAFF, Role.GUARDIAN];

// GET /api/students/:id/notes
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, ALL_ROLES);
    const { id } = await params;
    const notes = await getStudentNotes(actor.id, actor.roles, id);
    return Response.json({ notes });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/students/:id/notes
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, STAFF);
    const { id } = await params;
    const body = (await req.json()) as { category?: string; body?: string };
    if (!body.category || !body.body?.trim()) throw verr("fieldRequiredGeneric");
    const note = await createStudentNote(actor.id, actor.roles, id, body.category, body.body);
    return Response.json({ note }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
