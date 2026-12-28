import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { sendContact } from "@/server/needs";

// POST /api/needs/contact { body } — «تواصل مع الإدارة»: رسالةٌ تراها الإدارة في صفحة الاحتياجات.
export async function POST(req: Request): Promise<Response> {
  try {
    await sendContact(await requireAuth(req), ((await req.json()) as { body?: unknown }).body);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
