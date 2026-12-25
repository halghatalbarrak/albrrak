import { requireKidOrAuth } from "@/server/kid-mode";
import { errorResponse } from "@/server/http";
import { prepareFonts } from "@/server/mushaf-fonts";

export const maxDuration = 60;

// POST /api/mushaf/fonts — { page }: يجهّز خطّ صفحةٍ لم يُنسخ بعد. لأيّ حسابٍ: المحتوى ثابتٌ ببصمته، ولا يُستبدل قائم.
export async function POST(req: Request) {
  try {
    await requireKidOrAuth(req);
    return Response.json(await prepareFonts(((await req.json()) as { page?: unknown }).page));
  } catch (e) {
    return errorResponse(e);
  }
}
