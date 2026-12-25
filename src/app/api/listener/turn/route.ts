import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listenerView } from "@/server/muddakir-listeners";
import { listenerAct } from "@/server/quran-day-live";

export const dynamic = "force-dynamic";

// POST /api/listener/turn { action: finish, turnId } أو { action: break | back } — المسمّع في لوحته. الحصر في listenerAct.
export async function POST(req: Request): Promise<Response> {
  try {
    const { id } = await requireAuth(req);
    await listenerAct(id, await req.json());
    return Response.json(await listenerView(id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
