import { requireMuddakir } from "@/server/muddakir-staff";
import { listMushafFaces } from "@/server/muddakir-legacy";
import { errorResponse } from "@/server/http";

// GET /api/muddakir/quran — أوجه المصحف للقوائم المنسدلة (بيانات ثابتة، تُخزَّن مؤقّتاً).
export async function GET(req: Request) {
  try {
    await requireMuddakir(req, "view");
    const faces = await listMushafFaces();
    return Response.json({ faces }, {
      headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
