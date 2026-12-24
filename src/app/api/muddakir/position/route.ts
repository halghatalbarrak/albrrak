import { aerr, verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { getHafizPosition, setHafizPosition } from "@/server/muddakir-position";
import { requireMuddakir } from "@/server/muddakir-staff";

// موضع الحافظ — مدير المُدَّكِر وحده (caps.manage)، مباشرةً وفي أيّ وقت.
async function manager(req: Request) {
  const actor = await requireMuddakir(req, "view");
  if (!actor.caps.manage) throw aerr("positionByManager");
  return actor;
}

// GET /api/muddakir/position?studentId=…
export async function GET(req: Request) {
  try {
    await manager(req);
    const studentId = new URL(req.url).searchParams.get("studentId");
    if (!studentId) throw verr("hafizRequired");
    return Response.json(await getHafizPosition(studentId));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { studentId, page, certifyPrevious? }
export async function POST(req: Request) {
  try {
    const actor = await manager(req);
    const b = (await req.json()) as { studentId?: unknown; page?: unknown; certifyPrevious?: unknown };
    if (typeof b.studentId !== "string") throw verr("hafizRequired");
    if (typeof b.page !== "number") throw verr("invalidStartPage");
    const r = await setHafizPosition({ studentId: b.studentId, page: b.page, actorId: actor.id, certifyPrevious: b.certifyPrevious === true });
    return Response.json({ from: r.from, to: r.to, stage: r.stage, certified: r.certified });
  } catch (e) {
    return errorResponse(e);
  }
}
