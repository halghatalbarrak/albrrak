import { requireAuth } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { recordQuranDay } from "@/server/quran-day";

export const dynamic = "force-dynamic";

// POST /api/listener/events { events } — ضغطات المسمّع في اليوم القرآنيّ. الحصر في recordQuranDay.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireAuth(req);
    const { events } = (await req.json()) as { events?: unknown };
    if (!Array.isArray(events)) throw verr("eventsArrayRequired");
    return Response.json(await recordQuranDay(actor.id, events));
  } catch (e) {
    return errorResponse(e);
  }
}
