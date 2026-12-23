import { Role } from "@prisma/client";
import { drawStudent, getDraw, startCycle } from "@/server/hasad-draw";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const ROLES = [Role.TEACHER, Role.RECITER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

async function circleOf(req: Request): Promise<string> {
  const b = (await req.json()) as { circleId?: unknown };
  if (typeof b.circleId !== "string") throw verr("circleNotFound");
  return b.circleId;
}

// GET /api/hasad/draw?circleId= — دورة القرعة: من سُحب ومن بقي (§١٤).
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, ROLES);
    return Response.json(await getDraw(actor, new URL(req.url).searchParams.get("circleId") ?? ""));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST — الخادم يسحب طالباً عشوائيّاً ممّن بقي في الدورة.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ROLES);
    return Response.json(await drawStudent(actor, await circleOf(req)), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

// PUT — «دورة جديدة» للمدير.
export async function PUT(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json({ cycle: await startCycle(actor, await circleOf(req)) });
  } catch (e) {
    return errorResponse(e);
  }
}
