import { requireKidOrAuth } from "@/server/kid-mode";
import { verr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { assertCanSeeMarks, markMeeting, markRecitation, reviewSpot, studentOf, studentSpots } from "@/server/mushaf-marks";
import { readPos } from "@/server/mushaf-mark-store";
import { MARK_KINDS, type MarkKind } from "@/lib/mushaf/marks";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/mushaf/marks?studentId=&before= — مواضع أخطاء الطالب لمن يخصّه (assertCanSeeMarks).
export async function GET(req: Request) {
  try {
    const actor = await requireKidOrAuth(req);
    const q = new URL(req.url).searchParams;
    const id = await studentOf(actor.id, q.get("studentId"));
    await assertCanSeeMarks(actor, id);
    const before = q.get("before");
    return Response.json(await studentSpots(id, before && ISO.test(before) ? before : null));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/mushaf/marks — { action: "recite" | "meeting" | "review", studentId, surah, ayah, word, kind }.
// الصلاحيّة: التسميع لمن يسمّع الطالب، واللقاء لمشرفه، والمراجعة لمن يرى مواضعه.
export async function POST(req: Request) {
  try {
    const actor = await requireKidOrAuth(req);
    const b = (await req.json()) as Record<string, unknown>;
    const studentId = await studentOf(actor.id, b.studentId);
    const pos = readPos(b);
    if (b.action === "review") {
      await assertCanSeeMarks(actor, studentId);
      return Response.json(await reviewSpot(actor.id, studentId, pos));
    }
    if (b.kind !== null && !(MARK_KINDS as readonly unknown[]).includes(b.kind)) throw verr("invalidPosition");
    const kind = b.kind as MarkKind | null;
    if (b.action === "meeting") {
      await markMeeting({ actorId: actor.id, studentId, pos, line: Number(b.line) || 0, kind });
      return Response.json({ ok: true });
    }
    if (b.action !== "recite" || !["HIFZ", "TARSEEKH", "MURAJAAH"].includes(b.source as string)) throw verr("displayUnknownAction");
    if (typeof b.date !== "string" || !ISO.test(b.date)) throw verr("reviewDateRequired");
    return Response.json(await markRecitation({
      actorId: actor.id, studentId, date: b.date, source: b.source as "HIFZ", pos, kind,
      sessionId: typeof b.sessionId === "string" ? b.sessionId : null,
    }));
  } catch (e) {
    return errorResponse(e);
  }
}
