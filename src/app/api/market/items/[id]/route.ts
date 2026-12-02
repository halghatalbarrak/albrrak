import { prisma } from "@/lib/prisma";
import { MarketItemApproval } from "@prisma/client";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// GET /api/market/items/[id] — تفاصيل ثمرة (للطالب نفسه أو وليّه).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth(req);
    const { id } = await params;
    const item = await prisma.marketItem.findUnique({
      where: { id },
      select: {
        id: true, nameAr: true, descriptionAr: true, imageUrl: true,
        pricePoints: true, stock: true, active: true,
        approvalStatus: true, targetStudentId: true,
      },
    });
    if (!item || item.approvalStatus !== MarketItemApproval.APPROVED || !item.active) {
      throw verr("marketItemNotFound");
    }
    return Response.json(item);
  } catch (e) {
    return errorResponse(e);
  }
}
