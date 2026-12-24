import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { assignToListener, createListenerInvite, getListenersAdmin, setListenerStopped, stopListenerInvite } from "@/server/muddakir-listeners";
import { requireMuddakir } from "@/server/muddakir-staff";

export const dynamic = "force-dynamic";

// /api/muddakir/listeners — مسمّعو اليوم القرآنيّ: لمدير البرنامج وإدارة المنصّة.
export async function GET(req: Request): Promise<Response> {
  try {
    await requireMuddakir(req, "manage");
    return Response.json(await getListenersAdmin(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { action: invite | stopInvite | assign | stop | resume, … }
export async function POST(req: Request): Promise<Response> {
  try {
    const { id: actorId } = await requireMuddakir(req, "manage");
    const b = (await req.json()) as Record<string, unknown>;
    const text = (v: unknown): string => { if (typeof v !== "string" || !v) throw verr("listenerNotFound"); return v; };
    switch (b.action) {
      case "invite": return Response.json(await createListenerInvite(actorId), { status: 201 });
      case "stopInvite": await stopListenerInvite(actorId, text(b.id)); break;
      case "stop":
      case "resume": await setListenerStopped(actorId, text(b.userId), b.action === "stop"); break;
      case "assign": {
        const ids = b.studentIds;
        if (!Array.isArray(ids) || !ids.every((x): x is string => typeof x === "string")) throw verr("studentRequired");
        await assignToListener(actorId, text(b.userId), ids);
        break;
      }
      default: throw verr("noChangeRequested");
    }
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
