import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { absenceView, decideApology, expelHafiz, restoreHafiz } from "@/server/quran-day-absence";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day/absence — المعتذرون والموقوفون. النصوص لإدارة المنصّة وحدها، ومدير البرنامج يطّلع على الحال.
export async function GET(req: Request): Promise<Response> {
  try {
    const { roles } = await requireMuddakir(req, "manage");
    return Response.json(await absenceView(roles), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { action: accept | reject | restore | expel, id, date?, reason? } — لإدارة المنصّة وحدها.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireMuddakir(req, "manage");
    const { action, id, date, reason } = (await req.json()) as Record<string, unknown>;
    if (typeof id !== "string" || !id) throw verr("noChangeRequested");
    if (action === "accept" || action === "reject") await decideApology(actor, id, action === "accept");
    else if (action === "restore") await restoreHafiz(actor, id, date);
    else if (action === "expel") await expelHafiz(actor, id, reason);
    else throw verr("noChangeRequested");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
