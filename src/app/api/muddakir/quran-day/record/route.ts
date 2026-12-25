import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { requireMuddakir } from "@/server/muddakir-staff";
import { isPlatformAdmin } from "@/server/quran-day-absence";
import { quranDayRecords } from "@/server/quran-day-record";

export const dynamic = "force-dynamic";

// GET /api/muddakir/quran-day/record?student= — سجلّ أيّام الحافظ القرآنيّة. نصوص الأعذار لإدارة المنصّة وحدها.
export async function GET(req: Request): Promise<Response> {
  try {
    const { roles } = await requireMuddakir(req, "manage");
    const id = new URL(req.url).searchParams.get("student");
    if (!id) throw verr("studentRequired");
    return Response.json((await quranDayRecords([id], isPlatformAdmin(roles))).get(id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
