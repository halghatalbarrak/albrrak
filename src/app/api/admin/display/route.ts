import { DisplayScreenKind, Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { countDeletedScreens, createScreen, issueToken, listScreens, revokeToken, softDeleteScreen } from "@/server/display/screens";
import { addGroupSlide, addProgramSlide, createGroup, deleteGroup, getScreenDetail, listCirclesForGroup, listProgramsForSlides, reorderSlides, revealScreenToken, searchStudents, setPrayerAdjust, setSlide } from "@/server/display/admin";
import { type PrayerAdjust } from "@/lib/display-schedule";
import { addSchedule, reorderSchedules, setSchedule, softDeleteSchedule, type ScheduleInput } from "@/server/display/schedules";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const ADMIN: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

// GET /api/admin/display — قائمة الشاشات + البرامج؛ أو ?screenId=.. لتفصيل شاشة.
export async function GET(req: Request) {
  try {
    await requireRoles(req, ADMIN);
    const sp = new URL(req.url).searchParams;
    const students = sp.get("students");
    if (students != null) return Response.json({ students: await searchStudents(students) });
    const screenId = sp.get("screenId");
    if (screenId) return Response.json({ detail: await getScreenDetail(screenId) });
    if (sp.has("circles")) return Response.json({ circles: await listCirclesForGroup() });
    const [screens, programs, deleted] = await Promise.all([listScreens(), listProgramsForSlides(), countDeletedScreens()]);
    return Response.json({ screens, programs, deleted });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/admin/display — إجراءات: إنشاء شاشة، توليد/إلغاء رمز، شرائح برنامج، ضبط/ترتيب.
// (رفع الصور والخلفيّات في /api/admin/display/upload.)
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ADMIN);
    const b = (await req.json()) as Record<string, unknown>;
    switch (b.action) {
      case "createScreen": {
        if (b.kind !== "MOSQUE" && b.kind !== "HOME") throw verr("displayScreenKindRequired");
        return Response.json(await createScreen({ kind: b.kind as DisplayScreenKind, nameAr: String(b.nameAr ?? ""), studentId: typeof b.studentId === "string" ? b.studentId : null, refreshSec: typeof b.refreshSec === "number" ? b.refreshSec : undefined }), { status: 201 });
      }
      case "issueToken": {
        if (typeof b.screenId !== "string") throw verr("displayScreenRequired");
        return Response.json(await issueToken(b.screenId)); // { token } — يُعرض مرّةً واحدة
      }
      case "revokeToken": {
        if (typeof b.screenId !== "string") throw verr("displayScreenRequired");
        return Response.json(await revokeToken(b.screenId));
      }
      case "revealLink": {
        if (typeof b.screenId !== "string") throw verr("displayScreenRequired");
        return Response.json(await revealScreenToken(actor.id, b.screenId)); // { ok, token } | { ok:false, reason }
      }
      case "addSchedule": {
        if (typeof b.screenId !== "string" || typeof b.input !== "object" || b.input === null) throw verr("displayScheduleDataRequired");
        return Response.json(await addSchedule(actor.id, b.screenId, b.input as ScheduleInput), { status: 201 });
      }
      case "setSchedule": {
        if (typeof b.scheduleId !== "string" || typeof b.input !== "object" || b.input === null) throw verr("displayScheduleDataRequired");
        return Response.json(await setSchedule(actor.id, b.scheduleId, b.input as Partial<ScheduleInput>));
      }
      case "reorderSchedules": {
        if (typeof b.screenId !== "string" || !Array.isArray(b.orderedIds)) throw verr("displayOrderRequired");
        await reorderSchedules(actor.id, b.screenId, b.orderedIds.filter((x): x is string => typeof x === "string"));
        return Response.json({ ok: true });
      }
      case "setPrayerAdjust": {
        if (typeof b.screenId !== "string" || typeof b.adjust !== "object" || b.adjust === null) throw verr("displayPrayerTimesAdjustRequired");
        await setPrayerAdjust(actor.id, b.screenId, b.adjust as PrayerAdjust);
        return Response.json({ ok: true });
      }
      case "addProgramSlide": {
        if (typeof b.screenId !== "string" || typeof b.programId !== "string") throw verr("displayScreenAndProgramRequired");
        return Response.json(await addProgramSlide(actor.id, b.screenId, b.programId, typeof b.durationSec === "number" ? b.durationSec : undefined), { status: 201 });
      }
      case "setSlide": {
        if (typeof b.slideId !== "string") throw verr("displaySlideRequired");
        await setSlide(actor.id, b.slideId, { durationSec: typeof b.durationSec === "number" ? b.durationSec : undefined, active: typeof b.active === "boolean" ? b.active : undefined });
        return Response.json({ ok: true });
      }
      case "reorder": {
        if (typeof b.screenId !== "string" || !Array.isArray(b.orderedIds)) throw verr("displayOrderRequired");
        await reorderSlides(actor.id, b.screenId, b.orderedIds.filter((x): x is string => typeof x === "string"));
        return Response.json({ ok: true });
      }
      case "deleteScreen": {
        if (typeof b.screenId !== "string") throw verr("displayScreenRequired");
        await softDeleteScreen(actor.id, b.screenId);
        return Response.json({ ok: true });
      }
      case "deleteSchedule": {
        if (typeof b.scheduleId !== "string") throw verr("displayScheduleDataRequired");
        await softDeleteSchedule(actor.id, b.scheduleId);
        return Response.json({ ok: true });
      }
      case "createGroup": {
        const { screenId: gs, nameAr: gn, circleIds: gci, minStudents: gm } = b;
        if (typeof gs !== "string" || typeof gn !== "string") throw verr("displayGroupDataRequired");
        const cids = Array.isArray(gci) ? (gci as unknown[]).filter((x): x is string => typeof x === "string") : [];
        return Response.json(await createGroup(actor.id, gs, gn, cids, typeof gm === "number" ? gm : 3), { status: 201 });
      }
      case "addGroupSlide": {
        if (typeof b.screenId !== "string" || typeof b.groupId !== "string") throw verr("displayGroupDataRequired");
        return Response.json(await addGroupSlide(actor.id, b.screenId, b.groupId, typeof b.durationSec === "number" ? b.durationSec : undefined), { status: 201 });
      }
      case "deleteGroup": {
        if (typeof b.groupId !== "string") throw verr("displayGroupDataRequired");
        await deleteGroup(actor.id, b.groupId);
        return Response.json({ ok: true });
      }
      default:
        throw verr("displayUnknownAction");
    }
  } catch (e) {
    return errorResponse(e);
  }
}
