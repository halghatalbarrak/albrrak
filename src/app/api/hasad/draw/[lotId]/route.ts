import { Role } from "@prisma/client";
import { RESTART_OPTIONS } from "@/lib/hasad-rating";
import { parseDecision, parseFindings } from "@/server/hasad";
import { getLotFaces, HASAD_EXAMINERS, recordDrawHasad, returnLot } from "@/server/hasad-draw";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

type Ctx = { params: Promise<{ lotId: string }> };

// GET /api/hasad/draw/[lotId] — أوجه حصاد من وقعت عليه القرعة (للمختبِر المحايد).
export async function GET(req: Request, ctx: Ctx) {
  try {
    const actor = await requireRoles(req, [...HASAD_EXAMINERS]);
    return Response.json({ pages: await getLotFaces(actor, (await ctx.params).lotId) });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST — يسجّل حصاده بالقرار الإلزاميّ.
export async function POST(req: Request, ctx: Ctx) {
  try {
    const actor = await requireRoles(req, [...HASAD_EXAMINERS]);
    const b = (await req.json()) as Record<string, unknown>;
    const outcome = await recordDrawHasad(actor, { lotId: (await ctx.params).lotId, ...parseFindings(b), decision: parseDecision(b, RESTART_OPTIONS.DRAW) });
    return Response.json(outcome, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

// DELETE — «غائب — أعِده»: يرجع إلى دورته، ويبقى سطر السحب مسجَّلاً.
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const actor = await requireRoles(req, [Role.TEACHER, ...HASAD_EXAMINERS]);
    await returnLot(actor, (await ctx.params).lotId);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
