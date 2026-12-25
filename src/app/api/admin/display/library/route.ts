import { Role } from "@prisma/client";

import { requireRoles } from "@/server/auth";
import { addImage, copyYear, deleteImage, getLibrary, reorderImages, setHijriAdjust, setImage, setSeasonDate, setYearView, type ImagePatch } from "@/server/display/library";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

const ADMIN: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

// GET /api/admin/display/library?year=1448 — صور العام ومواسمه وإعلاناته (العام الحاليّ إن لم يُذكر).
export async function GET(req: Request) {
  try {
    await requireRoles(req, ADMIN);
    const year = new URL(req.url).searchParams.get("year");
    return Response.json(await getLibrary(year === null ? null : Number(year)));
  } catch (e) {
    return errorResponse(e);
  }
}

// POST — إجراءات المكتبة. (رفع الصور في /api/admin/display/upload بـ target=image.)
export async function POST(req: Request) {
  try {
    const actor = await requireRoles(req, ADMIN);
    const b = (await req.json()) as Record<string, unknown>;
    const id = typeof b.id === "string" ? b.id : "";
    switch (b.action) {
      case "addText": return Response.json(await addImage(actor.id, { slot: "AD", year: b.year, textAr: b.textAr }), { status: 201 });
      case "setImage": await setImage(actor.id, id, (b.patch ?? {}) as ImagePatch); break;
      case "deleteImage": await deleteImage(actor.id, id); break;
      case "reorder": await reorderImages(actor.id, b.slot, b.year, Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string") : []); break;
      case "setView": await setYearView(actor.id, b.year, b.perView, b.durationSec); break;
      case "setDate": await setSeasonDate(actor.id, { year: b.year, season: b.season, startsOn: b.startsOn, endsOn: b.endsOn, nameAr: b.nameAr }); break;
      case "setHijriAdjust": await setHijriAdjust(actor.id, b.value); break;
      case "copyYear": return Response.json(await copyYear(actor.id, b.from, b.to));
      default: throw verr("displayUnknownAction");
    }
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
