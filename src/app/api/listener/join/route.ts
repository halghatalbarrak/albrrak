import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { assertListenerInvite, joinAsListener, registerListener } from "@/server/muddakir-listeners";
import { checkActivateRateLimit } from "@/server/user-management";

export const dynamic = "force-dynamic";

// رابط تسجيل المسمّعين — عامّ، والرمز هو الإثبات.

// GET ?token=… — أصالحٌ الرابط؟
export async function GET(req: Request): Promise<Response> {
  try {
    await assertListenerInvite(new URL(req.url).searchParams.get("token"));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { token } بجلسة ⟵ يُضاف الدور لصاحبها. POST { token, name, phone, password } بلا جلسة ⟵ حسابٌ جديد.
export async function POST(req: Request): Promise<Response> {
  try {
    const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "0";
    if (!(await checkActivateRateLimit(ip))) return Response.json({ key: "tooMany" }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (req.headers.has("authorization")) await joinAsListener((await requireAuth(req)).id, b.token);
    else await registerListener({ token: b.token, name: b.name, phone: b.phone, password: b.password });
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
