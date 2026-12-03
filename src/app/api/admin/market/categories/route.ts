import { Role } from "@prisma/client";
import { listCategories, createCategory, updateCategory, setCategoryActive } from "@/server/market";
import { requireRoles, assertNotPreview } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/admin/market/categories
export async function GET(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    return Response.json({ categories: await listCategories(actor.id) });
  } catch (e) { return errorResponse(e); }
}

// POST /api/admin/market/categories — إنشاء تصنيف
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const body = (await req.json()) as Record<string, unknown>;
    const cat = await createCategory(actor.id, {
      nameAr: typeof body.nameAr === "string" ? body.nameAr : "",
      sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : 0,
    });
    return Response.json(cat, { status: 201 });
  } catch (e) { return errorResponse(e); }
}

// PATCH /api/admin/market/categories — تعديل أو تعطيل/تفعيل
export async function PATCH(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    assertNotPreview(actor);
    const body = (await req.json()) as Record<string, unknown>;
    if (typeof body.id !== "string") throw verr("marketCatNotFound");
    if (typeof body.active === "boolean" && body.nameAr === undefined) {
      return Response.json(await setCategoryActive(actor.id, body.id, body.active));
    }
    return Response.json(await updateCategory(actor.id, body.id, {
      nameAr: typeof body.nameAr === "string" ? body.nameAr : "",
      sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : 0,
    }));
  } catch (e) { return errorResponse(e); }
}
