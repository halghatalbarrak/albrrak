import { Role } from "@prisma/client";
import { holdForHasad, listBacklog } from "@/server/hasad-open";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

const ROLES = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/hasad/backlog — من تجاوز حزباً أو مرحلةً بلا حصاد (لا يوقف أحداً).
export async function GET(req: Request) {
  try {
    return Response.json({ students: await listBacklog(await requireRoles(req, ROLES)) });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { studentIds } — «أوقفه للحصاد» لمن اختارتهم الإدارة.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ROLES);
    const { studentIds } = (await req.json()) as { studentIds?: unknown };
    return Response.json(await holdForHasad(actor, Array.isArray(studentIds) ? studentIds.filter((x): x is string => typeof x === "string") : []));
  } catch (e) {
    return errorResponse(e);
  }
}
