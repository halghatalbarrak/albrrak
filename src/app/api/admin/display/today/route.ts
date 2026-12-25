import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { screenToday } from "@/server/display/auto";
import { screenById } from "@/server/display/screens";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const ADMIN: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

// GET /api/admin/display/today?screenId=.. — المعروض الآن على شاشة المسجد، وجدول اليوم، والصور الجارية.
export async function GET(req: Request) {
  try {
    await requireRoles(req, ADMIN);
    const screen = await screenById(new URL(req.url).searchParams.get("screenId") ?? "");
    if (!screen) throw verr("displayScreenNotFound");
    return Response.json(await screenToday(screen));
  } catch (e) {
    return errorResponse(e);
  }
}
