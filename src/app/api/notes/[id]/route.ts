import { NoteStatus, Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { prisma } from "@/lib/prisma";

const STAFF = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];

// PATCH /api/notes/:id
// - المعلّم: يعدّل body فقط إذا كانت NEW وهو مؤلّفها
// - المدير/المشرف: يعدّل status وguardianBody
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const actor = await requireRoles(req, STAFF);

    const note = await prisma.studentNote.findUnique({ where: { id: params.id } });
    if (!note) return Response.json({ error: "Not found" }, { status: 404 });

    const isAdmin = actor.roles.includes(Role.CIRCLE_MANAGER) || actor.roles.includes(Role.SUPER_ADMIN);
    const isTeacherOnly = actor.roles.includes(Role.TEACHER) && !isAdmin;

    const payload = (await req.json()) as { body?: string; status?: string; guardianBody?: string };

    if (isTeacherOnly) {
      if (note.authorId !== actor.id || note.status !== "NEW") throw verr("notAuthorized");
      if (!payload.body?.trim()) throw verr("fieldRequiredGeneric");
      const updated = await prisma.studentNote.update({
        where: { id: params.id },
        data: { body: payload.body.trim() },
      });
      return Response.json({ note: updated });
    }

    if (isAdmin) {
      const data: Record<string, unknown> = {};
      if (payload.status) {
        const VALID_STATUSES = Object.values(NoteStatus);
        if (!VALID_STATUSES.includes(payload.status as NoteStatus)) throw verr("fieldRequiredOrInvalid");
        data.status = payload.status;
        if (payload.status !== "NEW") {
          data.reviewedById = actor.id;
          data.reviewedAt = new Date();
        }
      }
      if (payload.guardianBody !== undefined) data.guardianBody = payload.guardianBody;
      const updated = await prisma.studentNote.update({ where: { id: params.id }, data });
      return Response.json({ note: updated });
    }

    throw verr("notAuthorized");
  } catch (e) {
    return errorResponse(e);
  }
}
