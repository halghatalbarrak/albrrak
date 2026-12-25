import { Role } from "@prisma/client";

import { assertNotPreview, requireRoles } from "@/server/auth";
import { listBrandAssets, replaceBrandAsset, restoreBrandAsset } from "@/server/brand-assets";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

export const dynamic = "force-dynamic";
const ADMIN: Role[] = [Role.SUPER_ADMIN];

// GET — صور المنصّة وحال كلٍّ منها.
export async function GET(req: Request) {
  try {
    return Response.json({ assets: await listBrandAssets(await requireRoles(req, ADMIN)) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return errorResponse(e); }
}

// POST — استبدال صورة (FormData: key وimage).
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ADMIN);
    assertNotPreview(actor);
    const form = await req.formData();
    const file = form.get("image");
    if (!(file instanceof File)) throw verr("imageRequired");
    return Response.json(await replaceBrandAsset(actor, form.get("key"), Buffer.from(await file.arrayBuffer())));
  } catch (e) { return errorResponse(e); }
}

// DELETE — إعادة الأصليّة ({ key }).
export async function DELETE(req: Request) {
  try {
    const actor = await requireRoles(req, ADMIN);
    assertNotPreview(actor);
    await restoreBrandAsset(actor, ((await req.json()) as { key?: unknown }).key);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
