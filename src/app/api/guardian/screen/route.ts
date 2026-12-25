import { requireAuth } from "@/server/auth";
import { homePreview, homeScreens, linkTv, unlinkTv } from "@/server/display/home";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };

// GET /api/guardian/screen — أبناؤه وتلفازاته المربوطة؛ أو ?child=.. لمعاينة شاشة ابنه. أبناؤه وحدهم، ولو كان مديراً.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const child = new URL(req.url).searchParams.get("child");
    return Response.json(child === null ? await homeScreens(actor) : await homePreview(actor, child), { headers: HEADERS });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/guardian/screen — { action: "link", studentId, pair } | { action: "unlink", id }.
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (b.action === "link") await linkTv(actor, b);
    else if (b.action === "unlink") await unlinkTv(actor, b.id);
    else throw verr("displayUnknownAction");
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
