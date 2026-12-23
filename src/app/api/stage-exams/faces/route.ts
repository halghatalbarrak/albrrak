import { Role } from "@prisma/client";
import { getStageFaces } from "@/server/hasad-overview";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/stage-exams/faces?studentId=&mainStageId= — أحزاب حصاد المرحلة بأوجهها (للمختبِر المحايد).
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    const q = new URL(req.url).searchParams;
    return Response.json({ hizbs: await getStageFaces(actor.id, q.get("studentId") ?? "", q.get("mainStageId") ?? "") });
  } catch (e) {
    return errorResponse(e);
  }
}
