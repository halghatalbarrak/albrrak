import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { getChildMonth } from "@/server/student-journey";

// GET /api/guardian/children/[studentId]/record?month=[YYYY-MM-DD] — سجلّ المتابعة اليوميّ للابن.
// ٤٠٣ لغير وليّه المرتبط به.
export async function GET(req: Request, { params }: { params: Promise<{ studentId: string }> }): Promise<Response> {
  try {
    const actor = await requireRoles(req, [Role.GUARDIAN, Role.SUPER_ADMIN]);
    const { studentId } = await params;
    return Response.json(await getChildMonth(actor.id, studentId, new URL(req.url).searchParams.get("month") || null));
  } catch (e) {
    if (e instanceof Error && e.message === "FORBIDDEN") return new Response(null, { status: 403 });
    return errorResponse(e);
  }
}
