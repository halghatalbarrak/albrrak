import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { closeQuranDay, closingPreview, openQuranDay, quranDayReport } from "@/server/quran-day";
import { openLiveDay } from "@/server/quran-day-live";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day?day= — تقرير اليوم القرآنيّ، و?closing=1 من سيُوقَفون بإغلاقه: لمدير البرنامج وإدارة المنصّة.
export async function GET(req: Request): Promise<Response> {
  try {
    await requireMuddakir(req, "manage");
    const q = new URL(req.url).searchParams;
    return Response.json(q.has("closing") ? await closingPreview() : await quranDayReport(q.get("day")), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { action: open } للتحضير والتوزيع الحيّ، أو { action: open, makeup: true } تعويضيٌّ بالإسناد اليدويّ، أو { action: close, confirmed: [من أُكّد إيقافهم] }
export async function POST(req: Request): Promise<Response> {
  try {
    const { id: actorId } = await requireMuddakir(req, "manage");
    const { action, makeup, confirmed } = (await req.json()) as { action?: unknown; makeup?: unknown; confirmed?: unknown };
    if (action === "open") await (makeup === true ? openQuranDay(actorId, undefined, undefined, true) : openLiveDay(actorId));
    else if (action === "close") await closeQuranDay(actorId, Array.isArray(confirmed) ? confirmed.filter((x): x is string => typeof x === "string") : []);
    else throw verr("noChangeRequested");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
