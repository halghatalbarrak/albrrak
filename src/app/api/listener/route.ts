import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listenerView } from "@/server/muddakir-listeners";

export const dynamic = "force-dynamic";

// GET /api/listener — المسمّع: المسندون إليه بالاسم والمحفوظ وحدهما. الحصر في listenerView.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireAuth(req);
    return Response.json(await listenerView(actor.id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
