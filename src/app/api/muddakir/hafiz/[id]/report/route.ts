import { aerr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { getHafizReport } from "@/server/muddakir-report";
import { requireMuddakir } from "@/server/muddakir-staff";

export const dynamic = "force-dynamic";

// GET /api/muddakir/hafiz/:id/report — تقرير الحافظ كاملاً، لمن يرى رئيسيّة المُدَّكِر.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { caps } = await requireMuddakir(req, "view");
    if (!caps.manage && !caps.admin) throw aerr("actionManagerOrAdmin");
    return Response.json(await getHafizReport((await params).id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
