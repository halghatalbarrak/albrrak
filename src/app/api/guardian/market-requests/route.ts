import { listPendingRequestsForGuardian } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/guardian/market-requests — طلبات الشراء المعلّقة لأبناء وليّ الأمر.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const requests = await listPendingRequestsForGuardian(actor.id);
    return Response.json({ requests });
  } catch (e) { return errorResponse(e); }
}
