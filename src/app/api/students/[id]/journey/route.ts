import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { getJourneyMonth, getJourneyProfile } from "@/server/student-journey";

// GET /api/students/[id]/journey — ملفّ الطالب. و?month=[YYYY-MM-DD] شهرُه الهجريّ (الفارغ = الحاليّ).
// ٤٠٣ لمعلّمٍ ليس الطالب في حلقته.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    const { id } = await ctx.params;
    const month = new URL(req.url).searchParams.get("month");
    return Response.json(month === null ? await getJourneyProfile(actor, id) : await getJourneyMonth(actor, id, month || null));
  } catch (e) {
    return errorResponse(e);
  }
}
