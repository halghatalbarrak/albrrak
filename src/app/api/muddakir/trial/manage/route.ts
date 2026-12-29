import { assertNotPreview } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { manageTrial, trialPage, uploadWelcome, type TrialAction } from "@/server/muddakir-trial";

// /api/muddakir/trial/manage — لمدير البرنامج وإدارة المنصّة. PUT صوت الشيخ (FormData: audio).
export async function GET(req: Request) {
  try {
    await requireMuddakir(req, "manage");
    return Response.json(await trialPage(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return errorResponse(e); }
}
export async function POST(req: Request) {
  try {
    const actor = await requireMuddakir(req, "manage");
    assertNotPreview(actor);
    await manageTrial(actor.id, (await req.json()) as TrialAction);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
export async function PUT(req: Request) {
  try {
    const actor = await requireMuddakir(req, "manage");
    assertNotPreview(actor);
    const file = (await req.formData()).get("audio");
    if (!(file instanceof File)) throw verr("trialAudioRequired");
    return Response.json(await uploadWelcome(actor.id, Buffer.from(await file.arrayBuffer())));
  } catch (e) { return errorResponse(e); }
}
