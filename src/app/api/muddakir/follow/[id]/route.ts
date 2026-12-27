import { requireAuth } from "@/server/auth";
import { getHafizJourney } from "@/server/hafiz-follow";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/muddakir/follow/:id — «مسيرة الحافظ»، لمن يراه في المتابعة.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    return Response.json(await getHafizJourney(await requireAuth(req), (await params).id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
