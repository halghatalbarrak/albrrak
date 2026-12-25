import { getBalance, getMyLedger } from "@/server/economy";
import { errorResponse } from "@/server/http";
import { requireKidOrAuth } from "@/server/kid-mode";
import { listBidderForStudent } from "@/server/market";

// GET /api/market/bidder?studentId=&categoryId= — البيدر للعرض: الطالب بيدرَه ورصيدَه (من حسابه أو من «وضع الطالب»)،
// ووليّ الأمر بيدر ابنه (studentId) ورصيدَه، ومن سواهما المعروضَ لعامّة الطلاب بلا رصيد. لا يكشف مُهدي الثمرة.
export async function GET(req: Request) {
  try {
    const actor = await requireKidOrAuth(req);
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") ?? undefined;
    const items = await listBidderForStudent(actor.id, studentId, url.searchParams.get("categoryId"));
    const balance = studentId ? await getBalance(studentId) : (await getMyLedger(actor.id))?.balance;
    return Response.json(balance === undefined ? { items } : { items, balance }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
