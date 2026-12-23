import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { createNewStudent, getNewStudentForm, parseNewStudent } from "@/server/new-student";

export const dynamic = "force-dynamic";

const ROLES = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/students/new — خيارات نموذج إضافة الطالب.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, ROLES);
    return Response.json(await getNewStudentForm(actor.id));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/students/new — يضيف الطالب ويسكّنه، ويعيد روابط التفعيل.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, ROLES);
    const body = (await req.json()) as Record<string, unknown>;
    const input = parseNewStudent(body, await getNewStudentForm(actor.id));
    const result = await createNewStudent(actor, input);
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
