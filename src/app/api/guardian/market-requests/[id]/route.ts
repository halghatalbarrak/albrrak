import { approvePurchaseRequest, rejectPurchaseRequest, cancelPurchaseRequest } from "@/server/market";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// PATCH /api/guardian/market-requests/[id] — موافقة أو رفض أو إلغاء طلب شراء.
// body: { action: "approve" | "reject" | "cancel" }
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAuth(req);
    const { id } = await ctx.params;
    const body = (await req.json()) as Record<string, unknown>;
    const action = body.action;
    if (action === "approve") {
      await approvePurchaseRequest(actor.id, id);
    } else if (action === "reject") {
      await rejectPurchaseRequest(actor.id, id);
    } else if (action === "cancel") {
      await cancelPurchaseRequest(actor.id, id);
    } else {
      throw verr("purchaseRequestNotPending");
    }
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
