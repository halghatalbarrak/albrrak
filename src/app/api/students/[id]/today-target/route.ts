import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { todayTarget } from "@/server/today-target";
import { errorResponse } from "@/server/http";

const ROLES = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.TECH_ADMIN];

/** GET → وجهة اليوم لطالبٍ (مراقي) — للمعاينة بعد التسكين في شاشة التسكين. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireRoles(req, ROLES);
    const { id } = await ctx.params;
    return Response.json(await todayTarget(id));
  } catch (e) {
    return errorResponse(e);
  }
}
