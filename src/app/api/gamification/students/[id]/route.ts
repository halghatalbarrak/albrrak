import { requireAuth } from "@/server/auth";
import { readStudentJourney } from "@/server/gamification/students";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

// GET /api/gamification/students/[id] — رحلة الطالب للعرض، دون منح أوسمة.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAuth(req);
    return Response.json(await readStudentJourney(actor, (await ctx.params).id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
