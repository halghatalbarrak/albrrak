import { MarketScope, Role } from "@prisma/client";

import {
  createMarketItem,
  listMarketItems,
  setMarketItemActive,
  softDeleteMarketItem,
  updateMarketItem,
  type MarketItemInput,
} from "@/server/market";
import { requireRoles, assertNotPreview } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// إدارة السلع (م٦ب) — للإدارة وحدها (كإدارة بنود م٦أ). الحرّاس المطلقة في market.ts.
const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// نقرأ حقول السلعة من الجسم؛ التحقّق التفصيليّ في market.validateItemInput.
function readItemBody(body: Record<string, unknown>): MarketItemInput {
  return {
    nameAr: typeof body.nameAr === "string" ? body.nameAr : "",
    pricePoints: typeof body.pricePoints === "number" ? body.pricePoints : NaN,
    imageUrl: typeof body.imageUrl === "string" ? body.imageUrl : null,
    stock:
      body.stock === null || body.stock === undefined
        ? null
        : typeof body.stock === "number"
          ? body.stock
          : NaN,
    // ج-١٢ب
    descriptionAr: typeof body.descriptionAr === "string" ? body.descriptionAr : "",
    sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : 0,
    imageUrls: Array.isArray(body.imageUrls) ? (body.imageUrls as unknown[]).filter((u): u is string => typeof u === "string") : [],
    categoryId: typeof body.categoryId === "string" ? body.categoryId : null,
    scope: (typeof body.scope === "string" && Object.values(MarketScope).includes(body.scope as MarketScope))
      ? (body.scope as MarketScope) : MarketScope.ALL,
    priceRiyal: body.priceRiyal == null ? null : typeof body.priceRiyal === "number" ? body.priceRiyal : NaN,
  };
}

// GET /api/admin/market — كل السلع (المفعّلة أوّلًا).
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json({ items: await listMarketItems(actor.id) });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/admin/market — إنشاء سلعة.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const body = (await req.json()) as Record<string, unknown>;
    const item = await createMarketItem(actor.id, readItemBody(body));
    return Response.json(item, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

// DELETE /api/admin/market?id=… — حذفٌ ناعم لسلعة.
export async function DELETE(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw verr("idRequired");
    await softDeleteMarketItem(actor.id, id);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

// PATCH /api/admin/market — تعديل سلعة، أو تعطيل/تفعيل (بحقل active وحده).
export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const body = (await req.json()) as Record<string, unknown>;
    if (typeof body.id !== "string") throw verr("idRequired");
    if (typeof body.active === "boolean" && body.nameAr === undefined) {
      const item = await setMarketItemActive(actor.id, body.id, body.active);
      return Response.json(item);
    }
    const item = await updateMarketItem(actor.id, body.id, readItemBody(body));
    return Response.json(item);
  } catch (e) {
    return errorResponse(e);
  }
}
