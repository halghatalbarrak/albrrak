import { aerr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { enrollableById, searchEnrollable } from "@/server/muddakir-enroll-search";
import { requireMuddakir } from "@/server/muddakir-staff";

// POST /api/muddakir/enrollable — بحث الإلحاق { q } أو طالبٌ بعينه { studentId }. قراءةٌ فقط، وPOST
// كي لا يُكتب الجوال في سجلّات الروابط. لمن كان يرى القائمة: المدير وإداريّ البرنامج.
export async function POST(req: Request) {
  try {
    const actor = await requireMuddakir(req, "view");
    if (!actor.caps.manage && !actor.caps.admin) throw aerr("actionManagerOrAdmin");
    const b = (await req.json()) as { q?: unknown; studentId?: unknown };
    if (typeof b.studentId === "string") return Response.json(await enrollableById(b.studentId));
    return Response.json(await searchEnrollable(typeof b.q === "string" ? b.q : ""));
  } catch (e) {
    return errorResponse(e);
  }
}
