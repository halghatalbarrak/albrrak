import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { myNotices, seeNotice } from "@/server/muddakir-notice";

// /api/muddakir/notices — إشعارات صاحب الحساب وحده. PATCH { id }: «علمت».
export async function GET(req: Request) {
  try {
    return Response.json({ notices: await myNotices((await requireAuth(req)).id) }, { headers: { "Cache-Control": "private, no-store" } });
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
