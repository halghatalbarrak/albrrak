import QRCode from "qrcode";
import { requireAuth } from "@/server/auth";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { createKidLink, deviceLabel, endKidDevice, enterKidMode, kidCookie, kidOverview } from "@/server/kid-mode";

export const dynamic = "force-dynamic";

// GET /api/guardian/kid — أجهزة أبنائه، وما راجعوه. أبناؤه وحدهم.
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    return Response.json(await kidOverview(actor.id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/guardian/kid — { action: "enter", studentId, code?, session } | { action: "link", studentId, code? } | { action: "end", deviceId }.
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (b.action === "enter") {
      const token = await enterKidMode(actor, { ...b, label: deviceLabel(req) });
      return Response.json({ ok: true }, { headers: { "Set-Cookie": kidCookie(token) } });
    }
    if (b.action === "link") {
      const { token, expiresAt } = await createKidLink(actor, b);
      // بعد # : لا يصل الرمز إلى سجلّات الخوادم.
      const url = `${new URL(req.url).origin}/kid#${token}`;
      return Response.json({ url, expiresAt, qr: await QRCode.toDataURL(url, { width: 320, margin: 2 }) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (b.action !== "end") throw verr("displayUnknownAction");
    await endKidDevice(actor, b.deviceId);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
