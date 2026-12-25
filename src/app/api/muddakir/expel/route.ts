import { requireRoles } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { expelForever, expelPreview } from "@/server/muddakir-expel";
import { PLATFORM_MANAGE_ROLES } from "@/server/muddakir-staff";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/muddakir/expel?hafiz= — ما سيُحذف وعدده. لإدارة المنصّة وحدها.
export async function GET(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, [...PLATFORM_MANAGE_ROLES]);
    const id = new URL(req.url).searchParams.get("hafiz");
    if (!id) throw verr("hafizRequired");
    return Response.json(await expelPreview(actor, id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { studentId, name, account } — الفصل النهائيّ بكتابة اسمه كاملاً. `account`: ما عرضته الصفحة عن حسابه.
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireRoles(req, [...PLATFORM_MANAGE_ROLES]);
    const { studentId, name, account } = (await req.json()) as Record<string, unknown>;
    if (typeof studentId !== "string" || !studentId) throw verr("hafizRequired");
    return Response.json(await expelForever(actor, { studentId, typedName: name, wipesAccount: account }));
  } catch (e) {
    return errorResponse(e);
  }
}
