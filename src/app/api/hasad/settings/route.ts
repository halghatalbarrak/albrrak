import { Role } from "@prisma/client";
import { setHasadSettings } from "@/server/hasad-settings";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

// PUT /api/hasad/settings — أوجه القرعة، وخصم المحاولة الثالثة، ومن وُكّل بالحصاد الطارئ ⚙ (المدير فقط).
export async function PUT(req: Request) {
  try {
    const actor = await requireRoles(req, [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN]);
    return Response.json(await setHasadSettings(actor, (await req.json()) as Parameters<typeof setHasadSettings>[1]));
  } catch (e) {
    return errorResponse(e);
  }
}
