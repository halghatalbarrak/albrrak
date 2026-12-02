import { selfPurchase } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// POST /api/market/purchase — الطالب يجني ثمرةً مباشرةً (بلا بائع/كود).
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    const body = (await req.json()) as Record<string, unknown>;
    if (typeof body.marketItemId !== "string") throw verr("marketItemRequired");
    const result = await selfPurchase(actor.id, body.marketItemId);
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
