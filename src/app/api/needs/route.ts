import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { openNeeds } from "@/server/needs";

export const dynamic = "force-dynamic";

// GET /api/needs — احتياجات الحلقات المفتوحة: لوليّ الأمر والمانح والإدارة.
export async function GET(req: Request): Promise<Response> {
  try {
    return Response.json({ needs: await openNeeds(await requireAuth(req)) });
  } catch (e) {
    return errorResponse(e);
  }
}
