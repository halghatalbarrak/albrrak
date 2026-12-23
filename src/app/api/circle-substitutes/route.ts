import { Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { cancelSubstitute, createSubstitute, getSubstitutePage, listSubstituteNotices, markSubstituteSeen } from "@/server/circle-substitute";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// /api/circle-substitutes — توكيل معلّم بديل. GET الصفحة (أو ?notices=1 لإشعارات البديل)،
// POST توكيل، DELETE إلغاء، PATCH «علمت». من يوكّل ومن يُلغي يُتحقَّق في circle-substitute.
const ROLES = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

async function handle(req: Request, run: (actorId: string) => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await run((await requireRoles(req, ROLES)).id));
  } catch (e) {
    return errorResponse(e);
  }
}
async function idOf(req: Request): Promise<string> {
  const { id } = (await req.json()) as { id?: unknown };
  if (typeof id !== "string") throw verr("idRequired");
  return id;
}

export const GET = (req: Request) =>
  handle(req, async (actor) => (new URL(req.url).searchParams.has("notices") ? { notices: await listSubstituteNotices(actor) } : getSubstitutePage(actor)));
export const POST = (req: Request) => handle(req, async (actor) => createSubstitute(actor, await req.json()));
export const DELETE = (req: Request) => handle(req, async (actor) => { await cancelSubstitute(actor, await idOf(req)); return { ok: true }; });
export const PATCH = (req: Request) => handle(req, async (actor) => { await markSubstituteSeen(actor, await idOf(req)); return { ok: true }; });
