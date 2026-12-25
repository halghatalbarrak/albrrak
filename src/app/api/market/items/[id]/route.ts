import { getMarketItemDetail } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/market/items/[id] — تفاصيل ثمرة (لمن هي في بيدره وحده).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAuth(req);
    const { id } = await params;
    const item = await getMarketItemDetail(actor.id, id);
    return Response.json(item);
  } catch (e) {
    return errorResponse(e);
  }
}
