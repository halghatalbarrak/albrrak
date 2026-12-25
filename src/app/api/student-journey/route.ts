import { modeOf } from "@/server/admin-modes";
import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listJourneyStudents } from "@/server/student-journey";

// GET /api/student-journey — أسماء الطلاب وحلقاتهم (المعلّم: حلقاته فقط).
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json({ students: await listJourneyStudents(actor, modeOf(req)) });
  } catch (e) {
    return errorResponse(e);
  }
}
