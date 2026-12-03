import { listStudentPurchaseRequests } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/market/requests — طلبات الشراء للطالب نفسه (كل الحالات).
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const requests = await listStudentPurchaseRequests(actor.id);
    return Response.json({ requests });
  } catch (e) { return errorResponse(e); }
}
