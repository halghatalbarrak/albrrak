import { listBidderForStudent } from "@/server/market";
import { getBalance } from "@/server/economy";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";

// GET /api/market/bidder?studentId= — بيدر الطالب (نافذةٌ للعرض) للطالب نفسه أو وليّه.
// بلا studentId: بيدر الحساب نفسه إن كان طالبًا. لا يكشف مصدر الثمرة (م٦ب-٢).
// إذا أُرسل studentId: يُضاف رصيده في الردّ لاستخدام وليّ الأمر في «صفحتي».
export async function GET(req: Request) {
  try {
    const actor = await requireAuth(req);
    const studentId = new URL(req.url).searchParams.get("studentId") ?? undefined;
    const items = await listBidderForStudent(actor.id, studentId);
    const balance = studentId ? await getBalance(studentId) : null;
    return Response.json(balance !== null ? { items, balance } : { items });
  } catch (e) {
    return errorResponse(e);
  }
}
