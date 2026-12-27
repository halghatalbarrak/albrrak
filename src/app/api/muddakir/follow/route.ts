import { requireAuth } from "@/server/auth";
import { getHafizFollow } from "@/server/hafiz-follow";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/muddakir/follow — «متابعة الحفّاظ»: الكلّ لمن يدير، وحفّاظ المشرف وحدهم.
export async function GET(req: Request): Promise<Response> {
  try {
    return Response.json(await getHafizFollow(await requireAuth(req)), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
