import { aerr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { getMuddakirOverview } from "@/server/muddakir-overview";
import { requireMuddakir } from "@/server/muddakir-staff";

export const dynamic = "force-dynamic";

// GET /api/muddakir/overview — رئيسيّة المُدَّكِر: لمدير المنصّة ومدير البرنامج وإداريّه (اطّلاعاً).
export async function GET(req: Request): Promise<Response> {
  try {
    const { caps } = await requireMuddakir(req, "view");
    if (!caps.manage && !caps.admin) throw aerr("actionManagerOrAdmin");
    return Response.json(await getMuddakirOverview(undefined, undefined, caps.manage), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
