import { errorResponse } from "@/server/http";
import { welcomeAudio } from "@/server/muddakir-trial";

// GET — صوت الشيخ الترحيبيّ لوسم الصوت، بأجزائه (Range).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    return await welcomeAudio((await ctx.params).id, req.headers.get("range"));
  } catch (e) { return errorResponse(e); }
}
