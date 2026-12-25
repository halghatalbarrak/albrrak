import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { SHOWS, type Show } from "@/lib/display-auto";
import { isImageSlot } from "@/lib/display-seasons";
import type { PreviewWhat } from "@/server/display/auto";
import { getPreview } from "@/server/display/public";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const ADMIN: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

// GET /api/admin/display/preview?screenId=..&what=NOW|IMAGES|ASR|MAGHRIB|MUDDAKIR|<خانة>&year=.. — الشاشة كما ستظهر، للمدير وحده.
export async function GET(req: Request) {
  try {
    await requireRoles(req, ADMIN);
    const q = new URL(req.url).searchParams;
    const what = q.get("what") ?? "NOW";
    let ask: PreviewWhat;
    if (what === "NOW") ask = { now: true };
    else if (what === "IMAGES") ask = { images: true };
    else if ((SHOWS as readonly string[]).includes(what)) ask = { show: what as Show };
    else if (isImageSlot(what)) ask = { slot: what, year: Number(q.get("year")) || null };
    else throw verr("displaySlotInvalid");
    const data = await getPreview(q.get("screenId") ?? "", ask);
    if (!data) throw verr("displayScreenNotFound");
    return Response.json(data);
  } catch (e) {
    return errorResponse(e);
  }
}
