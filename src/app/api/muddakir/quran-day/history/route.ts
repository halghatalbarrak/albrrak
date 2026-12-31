import { errorResponse } from "@/server/http";
import { hasadHistoryOfAll } from "@/server/muddakir-pledge";
import { requireMuddakir } from "@/server/muddakir-staff";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day/history — الحصاد الماضي لكلّ حافظٍ وتعهّده، لإدارة المنصّة ومدير مُدَّكِر.
export async function GET(req: Request): Promise<Response> {
  try {
    await requireMuddakir(req, "manage");
    return Response.json({ hafiz: Object.fromEntries(await hasadHistoryOfAll()) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
