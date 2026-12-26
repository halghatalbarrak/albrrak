import { assertNotPreview, requireAuth } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { adminChat, adminReply, chatAlert, hafizReply, keepSuspended, myChat } from "@/server/suspension-chat";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day/chat — محادثة الموقوف: بلا id لصاحب الحساب نفسه، و?id= لإدارة المنصّة وحدها، و?alert عدد الجديد.
export async function GET(req: Request): Promise<Response> {
  try {
    const who = await requireAuth(req), q = new URL(req.url).searchParams, id = q.get("id");
    if (q.has("alert")) return Response.json(await chatAlert(who), { headers: { "Cache-Control": "private, no-store" } });
    return Response.json({ chat: id ? await adminChat(who, id) : await myChat(who) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { text } من الحافظ، و{ id, text } أو { id, action: "keep" } من إدارة المنصّة.
export async function POST(req: Request): Promise<Response> {
  try {
    const who = await requireAuth(req);
    assertNotPreview(who);
    const { id, text, action } = (await req.json()) as Record<string, unknown>;
    if (id === undefined) await hafizReply(who, text);
    else if (typeof id !== "string") throw verr("chatNotFound");
    else if (action === "keep") await keepSuspended(who, id);
    else await adminReply(who, id, text);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
