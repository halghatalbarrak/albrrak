import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { liveView, parseLiveAction, runLiveAction } from "@/server/quran-day-live";

export const dynamic = "force-dynamic";

const actorOf = async (req: Request) => {
  const { id, caps } = await requireMuddakir(req, "supervise");
  return { id, manage: caps.manage };
};

// GET /api/muddakir/quran-day/live — التحضير واللوحات: للمدير الكلّ، وللمشرف حفّاظه وحدهم.
export async function GET(req: Request): Promise<Response> {
  try {
    return Response.json(await liveView(await actorOf(req)), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { action, … } — المشرف: attend و board (الحضور) و launch. والمدير: معها pause و resume و send و end ورقم اللوحة.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await actorOf(req);
    await runLiveAction(actor, parseLiveAction(await req.json()));
    return Response.json(await liveView(actor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
