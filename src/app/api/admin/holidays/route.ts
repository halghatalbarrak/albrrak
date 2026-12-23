import { Role } from "@prisma/client";
import { deleteAnnualHoliday, listAnnualHolidays, saveAnnualHoliday } from "@/server/annual-holidays";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// /api/admin/holidays — الإجازات السنويّة: عرضٌ وإضافةٌ وتعديلٌ وحذف. للإدارة وحدها.
const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
type Body = { id?: unknown; nameAr?: unknown; startsOn?: unknown; endsOn?: unknown };

async function handle(req: Request, run: (actorId: string, body: Body) => Promise<unknown>): Promise<Response> {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json(await run(actor.id, req.method === "GET" ? {} : ((await req.json()) as Body)));
  } catch (e) {
    return errorResponse(e);
  }
}
const idOf = (b: Body): string => { if (typeof b.id !== "string") throw verr("idRequired"); return b.id; };
const fields = ({ nameAr, startsOn, endsOn }: Body) => ({ nameAr, startsOn, endsOn });

export const GET = (req: Request) => handle(req, async () => ({ holidays: await listAnnualHolidays() }));
export const POST = (req: Request) => handle(req, (actor, b) => saveAnnualHoliday(actor, fields(b)));
export const PATCH = (req: Request) => handle(req, (actor, b) => saveAnnualHoliday(actor, { ...fields(b), id: idOf(b) }));
export const DELETE = (req: Request) => handle(req, async (actor, b) => { await deleteAnnualHoliday(actor, idOf(b)); return { ok: true }; });
