import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { addImage, checkPlace } from "@/server/display/library";
import { uploadPublicAsset } from "@/server/storage";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const ADMIN: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX = 25 * 1024 * 1024; // ٢٥ ميغا

// POST /api/admin/display/upload — صورةٌ للشاشة الافتراضيّة (file, slot, year): يرفع الأصل ويُنشئ السجلّ.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ADMIN);
    const form = await req.formData();
    const place = { slot: form.get("slot"), year: Number(form.get("year")) || null };
    checkPlace(place.slot, place.year);
    const file = form.get("file");
    if (!(file instanceof File)) throw verr("displayFileRequired");
    const ext = EXT[file.type];
    if (!ext) throw verr("displayFileTypeUnsupported");
    if (file.size > MAX) throw verr("displayFileTooBig");
    const url = await uploadPublicAsset(Buffer.from(await file.arrayBuffer()), { contentType: file.type, ext });
    return Response.json({ url, imageId: (await addImage(actor.id, { ...place, imageUrl: url })).id }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
