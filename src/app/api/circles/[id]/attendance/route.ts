import { circlesOnly } from "@/server/admin-modes";
import { Role, type AttendanceStatus } from "@prisma/client";
import { assertCanRecordCircle, getSessionRoster, recordSession, type AttendanceMark } from "@/server/attendance";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { classCalendar } from "@/server/class-days";

const RECORDER_ROLES = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// GET /api/circles/[id]/attendance?date=YYYY-MM-DD — قائمة الرصد ليوم (حاضر افتراضًا).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, RECORDER_ROLES);
    circlesOnly(req);
    const { id } = await ctx.params;
    const date = new URL(req.url).searchParams.get("date");
    if (!date) throw verr("dateRequired");
    await assertCanRecordCircle(actor.id, id, undefined, date);
    const noClass = (await classCalendar()).noClass(date);
    return Response.json({ roster: noClass ? [] : await getSessionRoster(id, date), noClass });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/circles/[id]/attendance — رصد جلسة (الاستثناءات فقط). المعلم حلقاته فقط.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, RECORDER_ROLES);
    circlesOnly(req);
    const { id } = await ctx.params;
    const b = (await req.json()) as { date?: unknown; exceptions?: unknown };
    if (typeof b.date !== "string") throw verr("dateRequired");
    if (!Array.isArray(b.exceptions)) throw verr("exceptionsListRequired");

    const exceptions: AttendanceMark[] = b.exceptions.map((raw) => {
      const m = raw as { studentId?: unknown; status?: unknown; note?: unknown };
      if (typeof m.studentId !== "string" || typeof m.status !== "string") {
        throw verr("invalidException");
      }
      return {
        studentId: m.studentId,
        status: m.status as AttendanceStatus,
        ...(typeof m.note === "string" ? { note: m.note } : {}),
      };
    });

    const result = await recordSession({
      circleId: id,
      date: b.date,
      exceptions,
      recorderId: actor.id,
    });
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
