import { circlesOnly } from "@/server/admin-modes";
import { Role } from "@prisma/client";
import { confirmAbsence, getAbsenceReview } from "@/server/absence-review";
import { requireRoles } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";

const ROLES = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/attendance/review — كشف «غائب» للمراجعة: المعلّم حلقاته وحدها، والإدارة كلّها.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, ROLES);
    circlesOnly(req);
    return Response.json(await getAbsenceReview(actor.id));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/attendance/review — «غائب فعلاً». الجسم: { circleId, studentId, date }. لا يمسّ الحضور ولا النقاط.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, ROLES);
    const b = (await req.json()) as { circleId?: unknown; studentId?: unknown; date?: unknown };
    if (typeof b.studentId !== "string" || typeof b.circleId !== "string") throw verr("studentRequired");
    if (typeof b.date !== "string") throw verr("dateRequired");
    await confirmAbsence({ actorId: actor.id, circleId: b.circleId, studentId: b.studentId, date: b.date });
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
