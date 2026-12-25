import { cancelCase, finishAttempt, HASAD_EXAMINERS, markAbsent, openAttempt, saveAttempt, type ProgressInput } from "@/server/hasad-cases";
import { requireRoles } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/hasad/cases/[id] — جلسة الحصاد للمختبِر المحايد: { action: open | save | finish | absent }.
// open يبدأ المحاولة أو يكملها، وsave يحفظ التقدّم، وfinish يختمها (وإعادة إرساله تُعيد نتيجته).
export async function POST(req: Request, ctx: Ctx) {
  try {
    const actor = await requireRoles(req, [...HASAD_EXAMINERS]);
    const { id } = await ctx.params;
    const b = (await req.json()) as Partial<ProgressInput> & { action?: string };
    if (b.action === "open") return Response.json(await openAttempt(actor, id));
    if (b.action === "absent") { await markAbsent(actor, id); return Response.json({ ok: true }); }
    if (typeof b.attemptId !== "string" || typeof b.position !== "number") throw verr("fieldRequiredOrInvalid");
    const input: ProgressInput = { attemptId: b.attemptId, position: b.position, findings: b.findings };
    if (b.action === "save") { await saveAttempt(actor, id, input); return Response.json({ ok: true }); }
    if (b.action === "finish") return Response.json(await finishAttempt(actor, id, input));
    throw verr("fieldRequiredOrInvalid");
  } catch (e) {
    return errorResponse(e);
  }
}

// DELETE — تُلغي الإدارة ما فُتح خطأً ولم يُسمع فيه شيء (الدور في cancelCase).
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const actor = await requireRoles(req, [...HASAD_EXAMINERS]);
    await cancelCase(actor, (await ctx.params).id);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
