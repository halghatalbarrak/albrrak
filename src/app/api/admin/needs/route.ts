import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { needsForAdmin, saveNeed, setContactHandled, setNeedClosed } from "@/server/needs";

export const dynamic = "force-dynamic";

// /api/admin/needs — احتياجات الحلقات ورسائل التواصل. للإدارة وحدها.
const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
type Body = { id?: unknown; title?: unknown; count?: unknown; description?: unknown; closed?: unknown; messageId?: unknown; handled?: unknown };

async function handle(req: Request, run: (actor: { id: string; roles: Role[] }, b: Body) => Promise<unknown>): Promise<Response> {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json(await run(actor, req.method === "GET" ? {} : ((await req.json()) as Body)));
  } catch (e) {
    return errorResponse(e);
  }
}

export const GET = (req: Request) => handle(req, (actor) => needsForAdmin(actor));
/** إضافةٌ، أو تعديلٌ بمعرّفه. */
export const POST = (req: Request) => handle(req, (actor, b) => saveNeed(actor, b));
/** إغلاق احتياجٍ أو فتحه، أو إنهاء رسالة. */
export const PATCH = (req: Request) => handle(req, async (actor, b) => {
  if (typeof b.messageId === "string") await setContactHandled(actor, b.messageId, b.handled === true);
  else if (typeof b.id === "string") await setNeedClosed(actor, b.id, b.closed === true);
  else throw verr("idRequired");
  return { ok: true };
});
