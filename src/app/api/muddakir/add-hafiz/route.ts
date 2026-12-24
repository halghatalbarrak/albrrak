import { requireMuddakir } from "@/server/muddakir-staff";
import { addHafizToMuddakir } from "@/server/muddakir-add-hafiz";
import { rangesFrom } from "@/server/muddakir-position";
import { errorResponse } from "@/server/http";

// POST /api/muddakir/add-hafiz — إنشاء حافظ جديد مع ملفّ مُدَّكِر (للمدير فقط).
export async function POST(req: Request) {
  try {
    const actor = await requireMuddakir(req, "manage");
    const body = (await req.json()) as {
      name?: string;
      phone?: string;
      birthDate?: string;
      gender?: string;
      supervisorId?: string;
      track?: number;
      isLegacy?: boolean;
      stage?: number;
      startPage?: number;
      fromNas?: boolean;
      memorized?: unknown;
    };
    const result = await addHafizToMuddakir(actor.id, { ...body, memorized: rangesFrom(body.memorized) });
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
