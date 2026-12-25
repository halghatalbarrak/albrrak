import { ADMIN_MODES } from "@/lib/admin-mode";
import { requireAuth } from "@/server/auth";
import { listGamiStudents } from "@/server/gamification/students";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/gamification/students?mode= — طلاب السائل ومرحلة كلٍّ منهم. النطاق في الخدمة.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const mode = new URL(req.url).searchParams.get("mode");
    return Response.json({ students: await listGamiStudents(actor, ADMIN_MODES.find((m) => m === mode)) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
