import { requireAuth } from "@/server/auth";
import { startPreview, signImpersonation, buildSetCookie } from "@/server/impersonation";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

// POST /api/impersonate/preview — يبدأ جلسة معاينة للقراءة فقط.
// SUPER_ADMIN أو CIRCLE_MANAGER (الحُرّاس في الخادم). بلا AuditLog (قراءةٌ لا كتابة).
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    const b = (await req.json()) as { targetUserId?: unknown };
    if (typeof b.targetUserId !== "string" || !b.targetUserId) {
      throw verr("targetRequired");
    }
    const payload = await startPreview(actor, b.targetUserId);
    return Response.json(
      { ok: true },
      { status: 200, headers: { "set-cookie": buildSetCookie(signImpersonation(payload)) } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
