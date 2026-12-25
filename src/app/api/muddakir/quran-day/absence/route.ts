import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { absenceView, decideApology, expelHafiz, fixAttendanceError, restoreHafiz, scheduleMakeup } from "@/server/quran-day-absence";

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

// POST { action: accept | reject | restore | attended | expel, id, reason? } لإدارة المنصّة وحدها، و{ action: schedule, id, date, listenerId } لمدير البرنامج أيضاً.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireMuddakir(req, "manage");
    const { action, id, date, reason, listenerId } = (await req.json()) as Record<string, unknown>;
    if (typeof id !== "string" || !id) throw verr("noChangeRequested");
    if (action === "accept" || action === "reject") await decideApology(actor, id, action === "accept");
    else if (action === "restore") await restoreHafiz(actor, id, reason);
    else if (action === "attended") await fixAttendanceError(actor, id);
    else if (action === "expel") await expelHafiz(actor, id, reason);
    else if (action === "schedule") await scheduleMakeup(actor.id, id, date, listenerId);
    else throw verr("noChangeRequested");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
