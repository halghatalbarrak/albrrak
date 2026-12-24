import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { getMyMonth } from "@/server/student-journey";

// GET /api/me/record?month=[YYYY-MM-DD] — سجلّ المتابعة اليوميّ لصاحب الحساب. null لغير الطالب.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireAuth(req);
    return Response.json(await getMyMonth(actor.id, new URL(req.url).searchParams.get("month") || null));
  } catch (e) {
    return errorResponse(e);
  }
}
