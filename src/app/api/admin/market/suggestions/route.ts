import { Role } from "@prisma/client";

import { assertNotPreview, requireRoles } from "@/server/auth";
import { verr } from "@/server/errors";
import { decideSuggestion, listSuggestionsForAdmin, type Decision } from "@/server/gift-suggestions";
import { errorResponse } from "@/server/http";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/admin/market/suggestions — ما ينتظر، وآخر ما بُتّ فيه.
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json(await listSuggestionsForAdmin(actor.id));
  } catch (e) { return errorResponse(e); }
}

// PATCH — { id, action: approve|reject, reason, priceRiyal, pricePoints, stock, showTo }.
export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof b.id !== "string") throw verr("idRequired");
    if (b.action !== "approve" && b.action !== "reject") throw verr("unknownActionApproveReject");
    await decideSuggestion(actor.id, b.id, { ...b, approve: b.action === "approve" } as Decision);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
