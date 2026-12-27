import { circlesOnly } from "@/server/admin-modes";
import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { getCirclePeriod, isPeriod } from "@/server/circle-period";
import { errorResponse } from "@/server/http";

// GET /api/attendance/period?circle=&period=week|month|quarter — استعراض الحلقة. المعلّم: حلقاته وحدها.
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    circlesOnly(req);
    const q = new URL(req.url).searchParams;
    const period = q.get("period");
    return Response.json(await getCirclePeriod(actor, q.get("circle") || null, isPeriod(period) ? period : "month"));
  } catch (e) {
    return errorResponse(e);
  }
}
