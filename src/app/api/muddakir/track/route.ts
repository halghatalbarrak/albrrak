import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { changeTrack, decideTrack, listTrackRequests, opineOnTrack } from "@/server/muddakir-track";

// /api/muddakir/track — تغيير المسار. GET الطلبات المعلّقة لمدير البرنامج.
// POST: approve | reject | set للمدير، وopinion للمشرف على حافظه. الصلاحيّة في الدالّة أيضاً.
export async function GET(req: Request) {
  try {
    await requireMuddakir(req, "manage");
    return Response.json({ requests: await listTrackRequests() });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireMuddakir(req, "supervise");
    const b = (await req.json()) as { action?: unknown; studentId?: unknown; track?: unknown; reason?: unknown; text?: unknown };
    if (typeof b.studentId !== "string") throw verr("hafizRequired");
    const who = { actorUserId: actor.id, studentId: b.studentId };
    if (b.action === "approve" || b.action === "reject") await decideTrack({ ...who, track: b.track, decision: b.action === "approve" ? "APPROVED" : "REJECTED", reason: b.reason });
    else if (b.action === "set") return Response.json(await changeTrack({ ...who, track: b.track }));
    else if (b.action === "opinion") await opineOnTrack({ ...who, text: b.text });
    else throw verr("displayUnknownAction");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
