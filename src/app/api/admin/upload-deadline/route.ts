import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { setUploadDeadlineSettings } from "@/server/upload-log";

// PUT /api/admin/upload-deadline — موعد رفع المعلّمين ⚙ (نهاية كلّ وقت، والمهلة، ونهايةٌ خاصّة بحلقة).
export async function PUT(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER]);
    const patch = (await req.json()) as Parameters<typeof setUploadDeadlineSettings>[1];
    return Response.json({ deadline: await setUploadDeadlineSettings(actor.id, patch) });
  } catch (e) {
    return errorResponse(e);
  }
}
