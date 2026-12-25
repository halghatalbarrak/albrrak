import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { screenToday } from "@/server/display/auto";
import { mosqueToken } from "@/server/display/screens";
import { errorResponse } from "@/server/http";

const ADMIN: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

// GET /api/admin/display — المعروض الآن على شاشة المسجد، وأوقات اليوم، والصور الجارية.
export async function GET(req: Request) {
  try {
    await requireRoles(req, ADMIN);
    return Response.json(await screenToday());
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/admin/display — رمز رابط الشاشة الثابت للنسخ (يُنشأ أوّل مرّة).
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ADMIN);
    return Response.json({ token: await mosqueToken(actor.id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
