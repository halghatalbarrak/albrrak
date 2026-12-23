import { Role } from "@prisma/client";
import type { HasadSettings } from "@/lib/hasad-rating";
import { setHasadSettings } from "@/server/hasad-settings";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// PUT /api/hasad/settings — الحدث التلقائيّ وأوزان التقدير وعتباته ⚙ (المدير فقط).
export async function PUT(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await setHasadSettings(actor, (await req.json()) as Partial<HasadSettings>));
  } catch (e) {
    return errorResponse(e);
  }
}
