import { getMarketItemDetail } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/market/items/[id] — تفاصيل ثمرة (معتمَدة ومفعَّلة فقط).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth(req);
    const { id } = await params;
    const item = await getMarketItemDetail(id);
    return Response.json(item);
  } catch (e) {
    return errorResponse(e);
  }
}
