import { Role } from "@prisma/client";
import { listAllPurchasesForAdmin, deliverPurchase } from "@/server/market";
import { requireRoles, assertNotPreview } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/admin/market/orders — كلّ الطلبات للإدارة
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json({ orders: await listAllPurchasesForAdmin(actor.id) });
  } catch (e) { return errorResponse(e); }
}

// PATCH /api/admin/market/orders — تسليم طلب
export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const body = (await req.json()) as Record<string, unknown>;
    if (typeof body.id !== "string") throw verr("purchaseNotFound");
    await deliverPurchase(actor.id, body.id);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
