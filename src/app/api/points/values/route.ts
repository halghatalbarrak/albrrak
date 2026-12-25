import { requireAuth } from "@/server/auth";
import { aerr } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { editableGroups, pointsEditor, pointsValues, setPointsValues } from "@/server/points-values";

export const dynamic = "force-dynamic";

// GET /api/points/values — قيم النقاط وما يجوز له ضبطه منها.
export async function GET(req: Request): Promise<Response> {
  try {
    const groups = editableGroups(await pointsEditor(await requireAuth(req)));
    if (!groups.length) throw aerr("notAuthorized");
    return Response.json({ groups, values: await pointsValues() });
  } catch (e) {
    return errorResponse(e);
  }
}

// PUT /api/points/values { ward: 5, … } — إدارة المنصّة، ومدير مُدَّكِر لنقاط برنامجه.
export async function PUT(req: Request): Promise<Response> {
  try {
    return Response.json({ values: await setPointsValues(await pointsEditor(await requireAuth(req)), await req.json()) });
  } catch (e) {
    return errorResponse(e);
  }
}
