import { verr } from "@/server/errors";
import { Role } from "@prisma/client";
import { uploadMarketImage } from "@/server/market";
import { requireRoles, assertNotPreview } from "@/server/auth";
import { errorResponse } from "@/server/http";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
const MAX_BYTES = 2 * 1024 * 1024; // ٢ ميغابايت
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

// POST /api/admin/market/images — رفع صورة بيدر (FormData، حقل image)
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const form = await req.formData();
    const file = form.get("image");
    if (!(file instanceof File)) throw verr("imageRequired");
    if (!ALLOWED.has(file.type)) throw verr("imageTypeUnsupported");
    if (file.size > MAX_BYTES) throw verr("imageTooBig");
    const buffer = Buffer.from(await file.arrayBuffer());
    const url = await uploadMarketImage(buffer, file.type);
    return Response.json({ url }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
