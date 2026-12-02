import { listStudentPurchases } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/market/orders — طلبات الطالب (للطالب نفسه).
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const orders = await listStudentPurchases(actor.id);
    return Response.json({ orders });
  } catch (e) {
    return errorResponse(e);
  }
}
