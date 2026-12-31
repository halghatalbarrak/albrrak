import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { myNotices, seeNotice } from "@/server/muddakir-notice";
import { addReminders } from "@/server/muddakir-reminders";

// /api/muddakir/notices — إشعارات صاحب الحساب وحده. PATCH { id }: «علمت».
export async function GET(req: Request) {
  try {
    const { id, impersonating } = await requireAuth(req);
    if (!impersonating) await addReminders(id);
    return Response.json({ notices: await myNotices(id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request) {
  try {
    const { id } = await requireAuth(req);
    await seeNotice(id, ((await req.json()) as { id?: unknown }).id);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
