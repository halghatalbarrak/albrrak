import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { readJourneyMaps } from "@/server/journey-map";

export const dynamic = "force-dynamic";

// GET /api/journey-map?student=<id|me> — خريطة «رحلتي». من يراها يقرّره readJourneyMaps.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const maps = await readJourneyMaps(actor, new URL(req.url).searchParams.get("student") || "me");
    return Response.json({ maps }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
