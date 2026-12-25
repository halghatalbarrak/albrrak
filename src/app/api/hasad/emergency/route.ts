import { Role } from "@prisma/client";
import { listEmergencyStudents, startEmergency } from "@/server/hasad-open";
import { requireRoles } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";

// الحصاد الطارئ: للمدير، ولمن وكّلته الإدارة (الصلاحية HASAD_EMERGENCY تُفحص في الخادم).
const ROLES = [Role.TEACHER, Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/hasad/emergency — الطلاب الذين يصلح لهم.
export async function GET(req: Request) {
  try {
    return Response.json({ students: await listEmergencyStudents(await requireRoles(req, ROLES)) });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { studentId } — يبدأ فوراً، بلا إعلان المعلّم.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ROLES);
    const { studentId } = (await req.json()) as { studentId?: unknown };
    if (typeof studentId !== "string") throw verr("fieldRequiredOrInvalid");
    return Response.json(await startEmergency(actor, studentId), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
