import { aerr, verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { getHafizPosition, getMushafMap, rangesFrom, setHafizPosition, setStartPosition } from "@/server/muddakir-position";
import { requireMuddakir } from "@/server/muddakir-staff";

// موضع الحافظ — مدير المُدَّكِر وحده (caps.manage)، مباشرةً وفي أيّ وقت.
async function manager(req: Request) {
  const actor = await requireMuddakir(req, "view");
  if (!actor.caps.manage) throw aerr("positionByManager");
  return actor;
}

// GET /api/muddakir/position?studentId=…  أو ?map=1 للمصحف وحده (الإضافة والإلحاق: لا حافظ بعد)
export async function GET(req: Request) {
  try {
    await manager(req);
    const q = new URL(req.url).searchParams;
    if (q.get("map")) return Response.json(await getMushafMap());
    const studentId = q.get("studentId");
    if (!studentId) throw verr("hafizRequired");
    return Response.json(await getHafizPosition(studentId));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { studentId, page, certifyPrevious?, fromNas?, memorized?: [[من، إلى], …] }  أو { studentId, start: true, fromNas?, stage?, page?, memorized? } عند الإلحاق
export async function POST(req: Request) {
  try {
    const actor = await manager(req);
    const b = (await req.json()) as { studentId?: unknown; page?: unknown; certifyPrevious?: unknown; fromNas?: unknown; start?: unknown; stage?: unknown; memorized?: unknown };
    if (typeof b.studentId !== "string") throw verr("hafizRequired");
    const fromNas = typeof b.fromNas === "boolean" ? b.fromNas : undefined;
    const memorized = rangesFrom(b.memorized);
    if (b.start === true) {
      await setStartPosition({ studentId: b.studentId, actorId: actor.id, fromNas, stage: typeof b.stage === "number" ? b.stage : undefined, page: typeof b.page === "number" ? b.page : undefined, memorized });
      return Response.json({ ok: true });
    }
    if (typeof b.page !== "number") throw verr("invalidStartPage");
    const r = await setHafizPosition({ studentId: b.studentId, page: b.page, actorId: actor.id, certifyPrevious: b.certifyPrevious === true, fromNas, memorized });
    return Response.json({ from: r.from, to: r.to, stage: r.stage, certified: r.certified });
  } catch (e) {
    return errorResponse(e);
  }
}
