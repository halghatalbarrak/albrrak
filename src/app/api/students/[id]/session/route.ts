import { RecitationGrade, Role } from "@prisma/client";
import {
  getSessionView,
  recordHifz,
  recordMurajaah,
  recordTarseekh,
  setRecitationGrade,
} from "@/server/daily-session";
import { deferSession } from "@/server/session-deferral";
import { requireAuth, requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { makeTimer } from "@/lib/timing";

const ROLES = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/students/[id]/session?date=YYYY-MM-DD — موضع الطالب + جلسة يومه.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, ROLES);
    const { id } = await ctx.params;
    const date = new URL(req.url).searchParams.get("date");
    if (!date) throw verr("dateRequired");
    const view = await getSessionView(actor.id, id, date);
    return Response.json(view);
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/students/[id]/session — تسجيل جزءٍ من الجلسة { kind, date, ... }.
//   hifz     ⟵ المعلم وحده (recordHifz يتحقّق) — العريف يُرفض
//   tarseekh/murajaah ⟵ المعلّم أو عريفٌ مُسنَد (الأحكام ٦، ٨ — يُتحقَّق في الخادم)
// requireAuth فقط: الحرّاس في الخادم تفصل الصلاحية لكل جزء (فالعريف طالبٌ لا معلّم).
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const t = makeTimer();
  try {
    const actor = await requireAuth(req);
    t.endAuth();
    const { id } = await ctx.params;
    const b = (await req.json()) as Record<string, unknown>;
    if (typeof b.date !== "string") throw verr("dateRequired");

    // «مؤجَّل» (حاضرٌ لم يُسمَّع لضيق الوقت): لا يحرّك الموضع ولا يمنح — سطرٌ محايد.
    if (b.kind === "defer") {
      await deferSession({ studentId: id, actorId: actor.id, date: b.date });
      return Response.json({ ok: true }, { status: 201 });
    }

    if (b.kind === "hifz") {
      const nums = ["fromSurah", "fromAyah", "toSurah", "toAyah", "attempts"] as const;
      for (const k of nums) {
        if (typeof b[k] !== "number") throw verr("fieldRequiredGeneric");
      }
      if (typeof b.mastered !== "boolean") throw verr("masteredFieldRequired");
      await recordHifz({
        studentId: id,
        date: b.date,
        fromSurah: b.fromSurah as number,
        fromAyah: b.fromAyah as number,
        toSurah: b.toSurah as number,
        toAyah: b.toAyah as number,
        attempts: b.attempts as number,
        mastered: b.mastered,
        teacherId: actor.id,
      });
      t.endDb(); t.log("/api/students/[id]/session hifz");
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json", "Server-Timing": t.header() } });
    }

    // تسميعٌ مرن (الحكم ٦): المعلّم الفاعل المسؤول، وله أن يُسنِد من سمّع فعلاً (listenerId).
    const listener = typeof b.listenerId === "string" ? { listenerId: b.listenerId } : {};

    if (b.kind === "tarseekh") {
      if (typeof b.done !== "boolean") throw verr("doneFieldRequired");
      await recordTarseekh({ studentId: id, date: b.date, done: b.done, actorId: actor.id, ...listener });
      t.endDb(); t.log("/api/students/[id]/session tarseekh");
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json", "Server-Timing": t.header() } });
    }

    if (b.kind === "murajaah") {
      // الحكم ٤ الموسّع: يُرصد مقدار ما رُوجِع اليوم (عدد المقاطع).
      if (typeof b.count !== "number") throw verr("murajaahAmountRequired");
      await recordMurajaah({ studentId: id, date: b.date, count: b.count, actorId: actor.id, ...listener });
      t.endDb(); t.log("/api/students/[id]/session murajaah");
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json", "Server-Timing": t.header() } });
    }

    // درجةٌ اختياريّة لما سُجِّل «تمّ»؛ null تمسحها.
    if (b.kind === "grade") {
      if (b.task !== "tarseekh" && b.task !== "murajaah") throw verr("unknownSessionKind");
      if (b.grade !== null && !Object.values(RecitationGrade).includes(b.grade as RecitationGrade)) throw verr("gradeInvalid");
      await setRecitationGrade({ studentId: id, date: b.date, task: b.task, grade: b.grade as RecitationGrade | null, actorId: actor.id });
      return Response.json({ ok: true }, { status: 201 });
    }

    throw verr("unknownSessionKind");
  } catch (e) {
    return errorResponse(e);
  }
}
