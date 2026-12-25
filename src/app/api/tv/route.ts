import QRCode from "qrcode";

import { pairTv, tvData } from "@/server/display/home";
import { withinRateLimit } from "@/server/display/rate-limit";
import { deviceLabel } from "@/server/kid-mode";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };
const ip = (req: Request) => (req.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "0";
const tvToken = (req: Request) => req.headers.get("x-tv-token")?.slice(0, 200) || null;
const failed = (e: unknown) => { console.error("[tv]", e instanceof Error ? e.message : String(e)); return new Response(null, { status: 500 }); };

/** نوع التلفاز من متصفّحه، ليعرفه وليّ الأمر في قائمته. */
function tvLabel(req: Request): string {
  const ua = req.headers.get("user-agent") ?? "";
  return /Tizen|SMART-TV|SamsungBrowser.*TV/i.test(ua) ? "Samsung TV" : /Web0S|webOS/i.test(ua) ? "LG TV" : /Android TV|GoogleTV|BRAVIA|AFT[A-Z]/i.test(ua) ? "Android TV" : deviceLabel(req);
}

// GET /api/tv — ما يعرضه هذا التلفاز (رمزه في الترويسة): 204 لم يُربط بعد، و410 فُكّ ربطه.
export async function GET(req: Request) {
  try {
    const token = tvToken(req);
    if (!token) return new Response(null, { status: 410 });
    if (!(await withinRateLimit(token, ip(req)))) return new Response(null, { status: 429 });
    const data = await tvData(token);
    return data === "WAIT" ? new Response(null, { status: 204 }) : data === "ENDED" ? new Response(null, { status: 410 }) : Response.json(data, { headers: HEADERS });
  } catch (e) {
    return failed(e);
  }
}

// POST /api/tv — رمز QR للربط. لا يعرض شيئاً حتى يمسحه وليّ الأمر من حسابه.
export async function POST(req: Request) {
  try {
    if (!(await withinRateLimit("tv-pair", ip(req)))) return new Response(null, { status: 429 });
    const { token, pair, pairUntil } = await pairTv(tvToken(req), tvLabel(req));
    // بعد # : لا يصل الرمز إلى سجلّات الخوادم.
    const qr = await QRCode.toDataURL(`${new URL(req.url).origin}/guardian/screen#${pair}`, { width: 640, margin: 2 });
    return Response.json({ token, qr, pairUntil: pairUntil.toISOString() }, { headers: HEADERS });
  } catch (e) {
    return failed(e);
  }
}
