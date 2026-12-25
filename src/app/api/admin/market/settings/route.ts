import { Role } from "@prisma/client";

import { assertNotPreview, requireRoles, type Actor } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { getAdText, getMarketBudget, getMarketPricing, listPriceChanges, repriceItems, setAdText, setMarketPricing } from "@/server/market-settings";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
const state = async (actor: Actor) => {
  const [pricing, budget, changes, adText] = await Promise.all([getMarketPricing(), getMarketBudget(actor.id), listPriceChanges(actor.id), getAdText()]);
  return Response.json({ pricing, budget, changes, adText });
};

// GET /api/admin/market/settings — التسعير، وملخّص الميزانية، وما يتغيّر لو أُعيد التسعير.
export async function GET(req: Request) {
  try { return await state(await requireRoles(req, MANAGER)); } catch (e) { return errorResponse(e); }
}

// PUT — { adText }: عبارة إعلان الثمار، أو { add, cap, budget }: التسعير. لا يمسّ جائزةً قائمة.
export async function PUT(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if ("adText" in body) await setAdText(actor.id, body.adText);
    else await setMarketPricing(actor.id, body);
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
