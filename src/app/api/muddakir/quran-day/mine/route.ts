import { requireAuth } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { apologise, myQuranDay, sendExcuse } from "@/server/quran-day-absence";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day/mine — الاعتذار والإيقاف للحافظ نفسه.
export async function GET(req: Request): Promise<Response> {
  try {
    return Response.json(await myQuranDay((await requireAuth(req)).id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { action: apologise | excuse, text } — الحافظ صاحب الحساب نفسه وحده.
export async function POST(req: Request): Promise<Response> {
  try {
    const { id } = await requireAuth(req);
    const { action, text } = (await req.json()) as Record<string, unknown>;
    if (action === "apologise") await apologise(id, text);
    else if (action === "excuse") await sendExcuse(id, text);
    else throw verr("noChangeRequested");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
