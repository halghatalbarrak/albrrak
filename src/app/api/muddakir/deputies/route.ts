import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { cancelDeputies, createDeputies, deputyNotices, deputyPage, seeDeputyNotice } from "@/server/muddakir-deputy";
import { requireMuddakir } from "@/server/muddakir-staff";

// /api/muddakir/deputies — الإنابة المؤقّتة. GET الصفحة وPOST الإنشاء وDELETE الإنهاء لمدير البرنامج والإداريّ وإدارة المنصّة.
// GET ?notices=1 وPATCH «علمت» لصاحب الحساب في إشعاراته وحدها.
async function handle(run: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await run());
  } catch (e) {
    return errorResponse(e);
  }
}

export const GET = (req: Request) => handle(async () => {
  if (new URL(req.url).searchParams.has("notices")) return { notices: await deputyNotices((await requireAuth(req)).id) };
  await requireMuddakir(req, "move");
  return deputyPage();
});
export const POST = (req: Request) => handle(async () => createDeputies((await requireMuddakir(req, "move")).id, await req.json()));
export const DELETE = (req: Request) => handle(async () => { await cancelDeputies((await requireMuddakir(req, "move")).id, await req.json()); return { ok: true }; });
export const PATCH = (req: Request) => handle(async () => { await seeDeputyNotice((await requireAuth(req)).id, ((await req.json()) as { id?: unknown }).id); return { ok: true }; });
