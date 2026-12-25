import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { navCounts } from "@/server/nav-counts";

// GET /api/nav-counts?path=…&mode=… — أعداد تبويبات الصفحة لصاحبها. تُطلب بعد عرض الصفحة وبعد كلّ إجراء.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const q = new URL(req.url).searchParams;
    const mode = q.get("mode");
    return Response.json(
      { counts: await navCounts(actor, q.get("path") ?? "", mode === "circles" || mode === "muddakir" ? mode : undefined) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
