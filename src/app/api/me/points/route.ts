import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { pointsStatement } from "@/server/points-statement";

export const dynamic = "force-dynamic";

// GET /api/me/points[?child=…][&before=YYYY-MM-DD] — كشف نقاط صاحب الحساب، أو ابنه المرتبط به. لا يُفتح كشف غيرهما.
export async function GET(req: Request): Promise<Response> {
  try {
    const { id } = await requireAuth(req);
    const q = new URL(req.url).searchParams;
    return Response.json(await pointsStatement(id, q.get("child"), q.get("before")), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
