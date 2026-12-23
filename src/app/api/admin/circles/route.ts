import { Gender, Role, TimeSlot } from "@prisma/client";
import { createCircle, listCircles, listPrograms, listTeachers } from "@/server/circles";
import { requireRoles } from "@/server/auth";
import { setUploadDeadlineSettings } from "@/server/upload-log";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const MANAGER = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
// القراءة تشمل المُسجِّل — يحتاج قائمة الحلقات لإسناد الطالب عند التحديد.
const READERS = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN, Role.REGISTRAR];

// GET /api/admin/circles — الحلقات + البرامج + المعلّمون (لنموذج الإنشاء وللإسناد).
export async function GET(req: Request) {
  try {
    await requireRoles(req, READERS);
    const [circles, programs, teachers] = await Promise.all([listCircles(), listPrograms(), listTeachers()]);
    return Response.json({ circles, programs, teachers });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/admin/circles — إنشاء حلقة { nameAr, timeSlot, gender, programId, location? }.
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, MANAGER);
    const b = (await req.json()) as Record<string, unknown>;
    if (b.timeSlot !== TimeSlot.ASR && b.timeSlot !== TimeSlot.MAGHRIB && b.timeSlot !== TimeSlot.ISHA) {
      throw verr("circleTimeSlotInvalid");
    }
    if (b.gender !== Gender.MALE && b.gender !== Gender.FEMALE) {
      throw verr("circleGenderInvalid");
    }
    if (typeof b.nameAr !== "string") throw verr("circleNameRequired");
    const teacherId = typeof b.teacherId === "string" && b.teacherId ? b.teacherId : null;
    const circle = await createCircle({
      nameAr: b.nameAr as string,
      timeSlot: b.timeSlot as import("@prisma/client").TimeSlot,
      gender: b.gender as import("@prisma/client").Gender,
      teacherId,
      location: typeof b.location === "string" ? b.location : null,
    });
    if (typeof b.endTime === "string" && b.endTime) await setUploadDeadlineSettings(actor.id, { circleEnds: { [circle.id]: b.endTime } });
    return Response.json(circle, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
