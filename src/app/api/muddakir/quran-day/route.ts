import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { closeQuranDay, openQuranDay, quranDayReport } from "@/server/quran-day";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day?day= — تقرير اليوم القرآنيّ: لمدير البرنامج وإدارة المنصّة.
export async function GET(req: Request): Promise<Response> {
  try {
    await requireMuddakir(req, "manage");
    return Response.json(await quranDayReport(new URL(req.url).searchParams.get("day")), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { action: open | close }
export async function POST(req: Request): Promise<Response> {
  try {
    const { id: actorId } = await requireMuddakir(req, "manage");
    const { action } = (await req.json()) as { action?: unknown };
    if (action === "open") await openQuranDay(actorId);
    else if (action === "close") await closeQuranDay(actorId);
    else throw verr("noChangeRequested");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
