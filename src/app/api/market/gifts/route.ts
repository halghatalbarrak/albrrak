import { assertNotPreview, requireAuth } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { addGuardianGift, giftCircles, listGuardianGifts } from "@/server/market";

// GET /api/market/gifts — هدايا وليّ الأمر نفسه وحالها، والحلقات التي يُهدى إليها.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const [gifts, circles] = await Promise.all([listGuardianGifts(actor.id), giftCircles()]);
    return Response.json({ gifts, circles });
  } catch (e) { return errorResponse(e); }
}

// POST /api/market/gifts — وليّ الأمر يهدي: لابنه، أو لحلقة، أو لكلّ الطلاب. تبدأ PENDING. الحرّاس في addGuardianGift.
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    assertNotPreview(actor);
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof b.nameAr !== "string") throw verr("marketItemNameRequired");
    const text = (v: unknown) => (typeof v === "string" ? v : null);
    const number = (v: unknown) => (v == null ? null : typeof v === "number" ? v : NaN);
    const item = await addGuardianGift(actor.id, {
      nameAr: b.nameAr, priceRiyal: number(b.priceRiyal), stock: number(b.stock), imageUrl: text(b.imageUrl),
      targetStudentId: text(b.targetStudentId), circleId: text(b.circleId),
    });
    return Response.json({ id: item.id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
