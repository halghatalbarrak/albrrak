import { Role } from "@prisma/client";

import { assertNotPreview, requireRoles, type Actor } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { getMarketBudget, getMarketPricing, listPriceChanges, repriceItems, setMarketPricing } from "@/server/market-settings";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
const state = async (actor: Actor) => {
  const [pricing, budget, changes] = await Promise.all([getMarketPricing(), getMarketBudget(actor.id), listPriceChanges(actor.id)]);
  return Response.json({ pricing, budget, changes });
};

// GET /api/admin/market/settings — التسعير، وملخّص الميزانية، وما يتغيّر لو أُعيد التسعير.
export async function GET(req: Request) {
  try { return await state(await requireRoles(req, MANAGER)); } catch (e) { return errorResponse(e); }
}

// PUT — { add, cap, budget }. لا يمسّ جائزةً قائمة.
export async function PUT(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    await setMarketPricing(actor.id, ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return await state(actor);
  } catch (e) { return errorResponse(e); }
}

// POST — { changes: [{ id, from, to }] }: «أعد التسعير» لما عُرض وأُكّد.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    await repriceItems(actor.id, ((await req.json().catch(() => null)) as { changes?: unknown } | null)?.changes);
    return await state(actor);
  } catch (e) { return errorResponse(e); }
}
