import { requireAuth } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { fixLoginData, listLoginLinks, sendLoginLink, type LoginLinksTab } from "@/server/login-links";

// إرسال بيانات الدخول — الصلاحيّة ونطاقها في طبقة الخادم (login-links.ts).
const tabOf = (v: unknown): LoginLinksTab | null => (v === "HAFIZ" || v === "GUARDIAN" ? v : null);

async function input(req: Request) {
  const b = (await req.json()) as Record<string, unknown>;
  const tab = tabOf(b.tab);
  if (!tab || typeof b.userId !== "string") throw verr("idRequired");
  return { b, tab, userId: b.userId };
}

// GET ?tab= — الأسماء وحالاتها.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    return Response.json(await listLoginLinks(actor.id, tabOf(new URL(req.url).searchParams.get("tab"))));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST — رسالةٌ جاهزة برابط التفعيل؛ fresh ⟵ رابطٌ جديد يُبطل القديم.
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    const { b, tab, userId } = await input(req);
    return Response.json(await sendLoginLink(actor.id, { tab, userId, fresh: b.fresh === true }));
  } catch (e) {
    return errorResponse(e);
  }
}

// PATCH — تصحيح الجوال أو إكمال تاريخ الميلاد.
export async function PATCH(req: Request) {
  try {
    const actor = await requireAuth(req);
    const { b, tab, userId } = await input(req);
    await fixLoginData(actor.id, {
      tab, userId,
      ...(typeof b.phone === "string" ? { phone: b.phone } : {}),
      ...(typeof b.birthDate === "string" ? { birthDate: b.birthDate } : {}),
    });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
