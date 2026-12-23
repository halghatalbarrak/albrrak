import { Role } from "@prisma/client";

import { suggestTrackForStudent } from "@/server/student-setup";
import { assertReadsStudent } from "@/server/student-access";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/students/[id]/track-suggestion — المسار المقترح للطالب وقائمة المسارات المفعّلة.
// يُستخدَم من واجهة تعيين المسار (نافذة NO_TRACK). للإدارة ومعلّم الطالب؛ وصلاحية assignMaraqiTrack تُحقَّق عند الحفظ.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAuth(req);
    const { id } = await ctx.params;
    await assertReadsStudent(actor, id, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.TECH_ADMIN]);
    const suggestion = await suggestTrackForStudent(id);
    return Response.json(suggestion);
  } catch (e) {
    return errorResponse(e);
  }
}
