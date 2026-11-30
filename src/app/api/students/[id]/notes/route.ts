import { NoteCategory, Role } from "@prisma/client";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";
import { prisma } from "@/lib/prisma";

const STAFF = [Role.TEACHER, Role.CIRCLE_MANAGER, Role.SUPER_ADMIN];
const GUARDIANS = [Role.GUARDIAN];
const ALL_ROLES = [...STAFF, ...GUARDIANS];

// GET /api/students/:id/notes
// - المعلّم: كلّ ملاحظات طلابه
// - المدير/المشرف: كلّ الملاحظات
// - ولي الأمر: SENT_TO_GUARDIAN فقط لأبنائه
export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const actor = await requireRoles(req, ALL_ROLES);
    const studentId = params.id;

    if (actor.roles.includes(Role.GUARDIAN)) {
      const link = await prisma.guardianLink.findFirst({
        where: { guardianId: actor.id, studentId, status: "ACTIVE" },
      });
      if (!link) throw verr("notAuthorized");

      const notes = await prisma.studentNote.findMany({
        where: { studentId, status: "SENT_TO_GUARDIAN" },
        orderBy: { createdAt: "desc" },
        select: { id: true, category: true, guardianBody: true, createdAt: true },
      });
      return Response.json({ notes });
    }

    if (actor.roles.includes(Role.TEACHER) && !actor.roles.includes(Role.CIRCLE_MANAGER) && !actor.roles.includes(Role.SUPER_ADMIN)) {
      const isTeacher = await prisma.circleTeacher.findFirst({
        where: {
          teacherId: actor.id,
          endedAt: null,
          circle: { enrollments: { some: { studentId, endedAt: null } } },
        },
      });
      if (!isTeacher) throw verr("notAuthorized");
    }

    const notes = await prisma.studentNote.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        category: true,
        body: true,
        status: true,
        guardianBody: true,
        authorId: true,
        reviewedById: true,
        reviewedAt: true,
        createdAt: true,
      },
    });
    return Response.json({ notes });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/students/:id/notes
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const actor = await requireRoles(req, STAFF);
    const studentId = params.id;

    if (actor.roles.includes(Role.TEACHER) && !actor.roles.includes(Role.CIRCLE_MANAGER) && !actor.roles.includes(Role.SUPER_ADMIN)) {
      const isTeacher = await prisma.circleTeacher.findFirst({
        where: {
          teacherId: actor.id,
          endedAt: null,
          circle: { enrollments: { some: { studentId, endedAt: null } } },
        },
      });
      if (!isTeacher) throw verr("notAuthorized");
    }

    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId, circleId: { not: null }, endedAt: null },
      orderBy: { startedAt: "desc" },
      select: { circleId: true },
    });
    if (!enrollment?.circleId) throw verr("circleRequired");

    const body = (await req.json()) as { category?: string; body?: string };
    if (!body.category || !body.body?.trim()) throw verr("fieldRequiredGeneric");

    const VALID_CATEGORIES = Object.values(NoteCategory);
    if (!VALID_CATEGORIES.includes(body.category as NoteCategory)) throw verr("fieldRequiredOrInvalid");

    const note = await prisma.studentNote.create({
      data: {
        studentId,
        circleId: enrollment.circleId,
        authorId: actor.id,
        category: body.category as NoteCategory,
        body: body.body.trim(),
      },
    });
    return Response.json({ note }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
