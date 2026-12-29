import { assertNotPreview, requireAuth, type Actor } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { answerWeek, heardWelcome, heavyAlerts, myTrial, seeHeavy, writeLetter } from "@/server/muddakir-trial";

// /api/muddakir/trial — الفترة التجريبية لصاحب الحساب. GET حاله، و?alerts=1 تنبيهات المشرف.
// POST: heard | letter | answer للحافظ، وseen للمشرف (والمدير عن أيّ حافظ).
const PRIVATE = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    if (new URL(req.url).searchParams.has("alerts")) return Response.json({ alerts: await heavyAlerts(actor.id) }, PRIVATE);
    return Response.json(await myTrial(actor), PRIVATE);
  } catch (e) { return errorResponse(e); }
}

const ACTIONS: Record<string, (actor: Actor, b: Record<string, unknown>) => Promise<void>> = {
  heard: (a) => heardWelcome(a),
  letter: (a, b) => writeLetter(a, b.text),
  answer: (a, b) => answerWeek(a, b.answer),
  seen: (a, b) => seeHeavy(a, b.id),
};

export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    assertNotPreview(actor);
    const b = (await req.json()) as Record<string, unknown>;
    const run = Object.hasOwn(ACTIONS, String(b.action)) ? ACTIONS[String(b.action)] : undefined;
    if (!run) throw verr("trialNotFound");
    await run(actor, b);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
