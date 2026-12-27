import { circlesOnly } from "@/server/admin-modes";
import { requireAuth } from "@/server/auth";
import { getPlacementBoard, placeInCircle } from "@/server/circle-placement";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";

// تسكين طالبٍ بلا حلقة: معلّم الحلقة في حلقته، والإدارة. ولا تسكين في مُدَّكِر. الحارس في الخادم.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    circlesOnly(req);
    return Response.json(await getPlacementBoard(actor.id));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { studentId, circleId }
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    circlesOnly(req);
    const b = (await req.json()) as { studentId?: unknown; circleId?: unknown };
    if (typeof b.studentId !== "string" || !b.studentId) throw verr("studentNotFound");
    if (typeof b.circleId !== "string" || !b.circleId) throw verr("circleNotSpecified");
    return Response.json(await placeInCircle({ actorId: actor.id, studentId: b.studentId, circleId: b.circleId }), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
