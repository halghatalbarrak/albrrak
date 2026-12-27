import { circlesOnly } from "@/server/admin-modes";
import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listJourneyStudents } from "@/server/student-journey";

// GET /api/student-journey — أسماء الطلاب وحلقاتهم (المعلّم: حلقاته فقط).
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    circlesOnly(req);
    return Response.json({ students: await listJourneyStudents(actor) });
  } catch (e) {
    return errorResponse(e);
  }
}
