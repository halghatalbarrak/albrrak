import { isLocale } from "@/lib/locale";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { myPledge, readPledge, signPledge } from "@/server/muddakir-pledge";

export const dynamic = "force-dynamic";
const PRIVATE = { headers: { "Cache-Control": "private, no-store" } };

// GET — ما على الحافظ صاحب الحساب وما وقّعه. ?id= مستندٌ واحد: لصاحبه ولإدارة المنصّة ومدير مُدَّكِر.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireAuth(req);
    const id = new URL(req.url).searchParams.get("id");
    return Response.json(id ? await readPledge(actor, id) : await myPledge(actor), PRIVATE);
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { ref, strokes, locale } — يوقّع الحافظ بنفسه.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireAuth(req);
    const { ref, strokes, locale } = (await req.json()) as Record<string, unknown>;
    return Response.json(await signPledge(actor, { ref, strokes }, isLocale(locale) ? locale : "ar"), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
