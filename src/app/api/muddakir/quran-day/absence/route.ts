import { aerr, verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { approveMeetingReturn, excludeHafiz, meetingAbsences, setTermStart } from "@/server/muddakir-meeting-absence";
import { decidesRequests } from "@/server/muddakir-requests";
import { requireMuddakir } from "@/server/muddakir-staff";
import { type AbsencePage, absenceView, decideApology, fixAttendanceError, restoreHafiz, scheduleMakeup } from "@/server/quran-day-absence";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day/absence — المعتذرون والموقوفون. النصوص لإدارة المنصّة وحدها، ومدير البرنامج يطّلع على الحال.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireMuddakir(req, "manage");
    const [view, meeting, schedules] = await Promise.all([absenceView(actor), meetingAbsences(), decidesRequests(actor.caps)]);
    return Response.json({ ...view, meeting, schedules } satisfies AbsencePage, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST لإدارة المنصّة وحدها: { action: accept | reject | restore | attended | approveMeeting, id, reason? } و{ action: exclude, id: الحافظ }.
// ولمدير مُدَّكِر: { action: schedule, id, date, listenerId }. ولهما: { action: term, date }.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireMuddakir(req, "manage");
    const { action, id, date, reason, listenerId } = (await req.json()) as Record<string, unknown>;
    if (action === "term") { await setTermStart(actor.id, date); return Response.json({ ok: true }); }
    if (typeof id !== "string" || !id) throw verr("noChangeRequested");
    if (action === "accept" || action === "reject") await decideApology(actor, id, action === "accept");
    else if (action === "restore") await restoreHafiz(actor, id, reason);
    else if (action === "attended") await fixAttendanceError(actor, id);
    else if (action === "approveMeeting") await approveMeetingReturn(actor, id);
    else if (action === "exclude") await excludeHafiz(actor, id);
    else if (action === "schedule") {
      if (!(await decidesRequests(actor.caps))) throw aerr("makeupManagerOnly");
      await scheduleMakeup(actor.id, id, date, listenerId);
    }
    else throw verr("noChangeRequested");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
