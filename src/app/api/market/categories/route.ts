import { listActiveCategories } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/market/categories — التصنيفات النشطة (للطالب/الولي للفلتر)
export async function GET(req: Request) {
  try {
    await requireAuth(req);
    return Response.json({ categories: await listActiveCategories() });
  } catch (e) { return errorResponse(e); }
}
