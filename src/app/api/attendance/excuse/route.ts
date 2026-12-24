import { requestAbsenceExcuse, requestPreExcuse } from "@/server/attendance";
import { requireAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { requestLeave } from "@/server/leave";

// POST /api/attendance/excuse — الطالب/الولي يقدّم طلب عذرٍ أو استئذانٍ مسبق (§١٠٫٢).
//   kind: "PRE"    ⟵ مستأذن مسبقًا (تاريخٌ لم يأتِ بعد)
//   kind: "LEAVE"  ⟵ استئذانٌ ليومٍ أو لمدّةٍ (from/to) أو متكرّرٌ أسبوعيّاً (weekdays)
//   kind: "EXCUSE" ⟵ غائب بعذر (غيابٌ واقع)
// القبول لاحقًا بيد صاحب صلاحية ABSENCE_EXCUSE (مسارٌ منفصل).
export async function POST(req: Request) {
  try {
    const actor = await requireAuth(req);
    const b = (await req.json()) as {
      studentId?: unknown;
      date?: unknown;
      reason?: unknown;
      kind?: unknown;
      from?: unknown;
      to?: unknown;
      weekdays?: unknown;
    };
    if (typeof b.studentId !== "string") throw verr("studentRequired");
    if (b.kind === "LEAVE") {
      const leave = await requestLeave({ studentId: b.studentId, from: b.from, to: b.to, weekdays: b.weekdays, reason: b.reason, requestedBy: actor.id });
      return Response.json({ approvalId: leave.id }, { status: 201 });
    }
    if (typeof b.date !== "string") throw verr("dateRequired");
    if (typeof b.reason !== "string" || !b.reason.trim()) {
      throw verr("excuseReasonRequired");
    }
    if (b.kind !== "PRE" && b.kind !== "EXCUSE") {
      throw verr("unknownRequestType");
    }

    const args = {
      studentId: b.studentId,
      date: b.date,
      reason: b.reason,
      requestedBy: actor.id,
    };
    const approval =
      b.kind === "PRE" ? await requestPreExcuse(args) : await requestAbsenceExcuse(args);
    return Response.json({ approvalId: approval.id }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
