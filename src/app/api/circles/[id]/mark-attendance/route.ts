import { AttendanceStatus, Role } from "@prisma/client";
import { markStudentAttendance } from "@/server/attendance";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { makeTimer } from "@/lib/timing";

const ROLES = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// POST /api/circles/[id]/mark-attendance — تأشير حضور طالبٍ واحد (الشاشة الموحّدة).
// الجسم: { studentId, status, date, lateMinutes? }. «مستأذن» لا يُرسَل هنا — يُقدَّم عبر مسار العذر.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const t = makeTimer();
  try {
    const actor = await requireRoles(req, ROLES);
    t.endAuth();
    const { id } = await ctx.params;
    const b = (await req.json()) as { studentId?: unknown; status?: unknown; date?: unknown; lateMinutes?: unknown };
    if (typeof b.studentId !== "string") throw verr("studentRequired");
    if (typeof b.date !== "string") throw verr("dateRequired");
    if (typeof b.status !== "string" || !Object.values(AttendanceStatus).includes(b.status as AttendanceStatus)) {
      throw verr("unknownAttendanceStatus");
    }
    if (b.lateMinutes != null && typeof b.lateMinutes !== "number") throw verr("lateMinutesInvalid");
    const res = await markStudentAttendance({ circleId: id, studentId: b.studentId, status: b.status as AttendanceStatus, lateMinutes: b.lateMinutes as number | null | undefined, date: b.date, recorderId: actor.id });
    t.endDb();
    t.log("/api/circles/[id]/mark-attendance");
    return new Response(JSON.stringify(res), {
      status: 201,
      headers: { "Content-Type": "application/json", "Server-Timing": t.header() },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
