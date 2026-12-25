import { Role } from "@prisma/client";
import { openSeason, type SeasonInput } from "@/server/hasad-open";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// POST /api/hasad/seasons — تفتح الإدارة الحصاد الفصليّ { name, startsOn, endsOn, circleIds }.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await openSeason(actor, (await req.json()) as SeasonInput), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
