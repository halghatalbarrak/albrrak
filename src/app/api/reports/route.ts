import { assertNotPreview, requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listReports, publishReport, readReport, setGoals } from "@/server/program-reports";

export const dynamic = "force-dynamic";

const PRIVATE = { headers: { "Cache-Control": "private, no-store" } };
const text = (v: unknown): string => (typeof v === "string" ? v : "");

// GET /api/reports — القائمة، و?kind=day|month&id= تقريرٌ بعينه. غير الإدارة يرى المنشور وحده.
export async function GET(req: Request): Promise<Response> {
  try {
    const who = await requireAuth(req), q = new URL(req.url).searchParams;
    return Response.json(q.has("kind") ? await readReport(who, q.get("kind"), text(q.get("id"))) : await listReports(who), PRIVATE);
  } catch (e) {
    return errorResponse(e);
  }
}

// POST { kind, id, publish } نشرٌ أو إلغاؤه، أو { id, goals } أهداف الشهر التالي.
export async function POST(req: Request): Promise<Response> {
  try {
    const who = await requireAuth(req);
    assertNotPreview(who);
    const b = (await req.json()) as Record<string, unknown>;
    if ("goals" in b) await setGoals(who, text(b.id), b.goals);
    else await publishReport(who, b.kind, text(b.id), b.publish === true);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
