import { Role } from "@prisma/client";
import { getHasadOverview } from "@/server/hasad-overview";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/hasad/overview — صفحة الحصاد (§١٤) بحسب الدور: المعلّم يتابع طلابه، والمختبِر والمدير يحصدان.
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.TEACHER, Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await getHasadOverview(actor));
  } catch (e) {
    return errorResponse(e);
  }
}
