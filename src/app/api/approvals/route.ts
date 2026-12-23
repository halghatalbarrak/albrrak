import { Role } from "@prisma/client";
import { listPendingApprovals } from "@/server/pending";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/approvals — كلّ الاعتمادات المعلّقة (المدير فقط)، من مصدر عدّاد الرئيسيّة نفسه.
export async function GET(req: Request) {
  try {
    await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await listPendingApprovals());
  } catch (e) {
    return errorResponse(e);
  }
}
