import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { readKhatmCards } from "@/server/khatm-cards";

export const dynamic = "force-dynamic";

// GET /api/khatm?ids=a,b — بطاقات الختمة. من يراها يقرّره readKhatmCards.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(Boolean);
    return Response.json(await readKhatmCards(actor, ids), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
