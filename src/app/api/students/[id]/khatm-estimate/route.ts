import { Role } from "@prisma/client";

import { estimateKhatmDate } from "@/server/estimate-khatm";
import { aerr } from "@/server/errors";
import { canReadStudent } from "@/server/student-access";
import { requireRoles } from "@/server/auth";
import { errorResponse } from "@/server/http";

const ADMIN_ROLES: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.REGISTRAR];
const ALL_ROLES: Role[] = [...ADMIN_ROLES, Role.TEACHER, Role.GUARDIAN, Role.DONOR, Role.STUDENT];

// GET /api/students/[id]/khatm-estimate
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRoles(req, ALL_ROLES);
    const { id } = await ctx.params;

    // الإدارة، ومعلّم الطالب، والطالب نفسه، ووليّه. وغيرهم ٤٠٣، إلا المانح فيرى أياماً تقريبيّة.
    const reads = await canReadStudent(actor, id, ADMIN_ROLES);
    if (!reads && !actor.roles.includes(Role.DONOR)) throw aerr("studentOutOfScope");

    const result = await estimateKhatmDate(id);

    // المانح: يرى أياماً تقريبيّة بلا تاريخ دقيق
    if (!reads) {
      if (result.kind === "DATE") {
        const daysRemaining = Math.ceil(
          (result.date.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
        );
        return Response.json({ kind: "DAYS_APPROX", daysRemaining });
      }
      return Response.json({ kind: result.kind });
    }

    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
