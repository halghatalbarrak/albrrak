import { assertNotPreview, requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { readTrialChat, sendTrialChat } from "@/server/muddakir-trial";

// /api/muddakir/trial/chat — محادثة المستجدّ ورفيقه، لهما وحدهما. GET ?id= وPOST { id, text }.
export async function GET(req: Request) {
  try {
    return Response.json(await readTrialChat(await requireAuth(req), new URL(req.url).searchParams.get("id")), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return errorResponse(e); }
}
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    assertNotPreview(actor);
    const b = (await req.json()) as { id?: unknown; text?: unknown };
    await sendTrialChat(actor, b.id, b.text);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
