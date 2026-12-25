import { assertNotPreview } from "@/server/auth";
import { addSuggestion, listSuggestions, markSuggestionsSeen } from "@/server/gift-suggestions";
import { errorResponse } from "@/server/http";
import { requireKidOrAuth } from "@/server/kid-mode";

// GET /api/market/suggestions — اقتراحات الطالب نفسه؛ وبـ?studentId= اقتراحات ابنٍ لوليّ أمره.
export async function GET(req: Request) {
  try {
    const actor = await requireKidOrAuth(req);
    return Response.json({ suggestions: await listSuggestions(actor.id, new URL(req.url).searchParams.get("studentId") ?? undefined) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return errorResponse(e); }
}

// POST /api/market/suggestions — { nameAr, reason? }: الطالب من حسابه، أو من «وضع الطالب».
export async function POST(req: Request) {
  try {
    const actor = await requireKidOrAuth(req);
    assertNotPreview(actor);
    const suggestion = await addSuggestion(actor.id, ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return Response.json({ suggestion }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}

// PATCH /api/market/suggestions — رأى الطالب القرارات.
export async function PATCH(req: Request) {
  try {
    const actor = await requireKidOrAuth(req);
    assertNotPreview(actor);
    await markSuggestionsSeen(actor.id);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
