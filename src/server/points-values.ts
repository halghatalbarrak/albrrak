import type { Prisma, PrismaClient, Role } from "@prisma/client";

import { DEFAULT_POINTS, POINT_GROUPS, pointBounds, type PointGroup, type PointsKey, type PointsValues } from "@/lib/points";
import { prisma } from "@/lib/prisma";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { muddakirCaps, PLATFORM_MANAGE_ROLES } from "./muddakir-staff";

// قيم نقاط مُدَّكِر والحصاد كما ضبطتها الإدارة. تغييرها يسري على ما بعده، ولا يمسّ ما قُيّد.

type Db = PrismaClient | Prisma.TransactionClient;
const VALUES = "points.values";
/** أوّل يومٍ في النظام، يضبطه الترحيل: لا أثر رجعيّاً. */
export const POINTS_START = "points.startsOn";

const read = async (db: Db, key: string) => (await db.setting.findFirst({ where: { programId: null, key }, select: { value: true } }))?.value;

export async function pointsValues(db: Db = prisma): Promise<PointsValues> {
  return { ...DEFAULT_POINTS, ...((await read(db, VALUES)) as Partial<PointsValues> | undefined) };
}

export async function pointsStart(db: Db = prisma): Promise<string | null> {
  const v = await read(db, POINTS_START);
  return typeof v === "string" ? v : null;
}

export interface PointsEditor { id: string; roles: readonly Role[]; /** مدير برنامج مُدَّكِر. */ muddakir: boolean }

export const pointsEditor = async (a: { id: string; roles: Role[] }, db: Db = prisma): Promise<PointsEditor> => ({ id: a.id, roles: a.roles, muddakir: (await muddakirCaps(db, a)).manage });

/** ما يجوز له ضبطه: إدارة المنصّة الكلّ، ومدير مُدَّكِر نقاط برنامجه. */
export function editableGroups(a: PointsEditor): PointGroup[] {
  if (a.roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r))) return ["daily", "quran", "hasad"];
  return a.muddakir ? ["daily", "quran"] : [];
}

export async function setPointsValues(actor: PointsEditor, patch: unknown, db: PrismaClient = prisma): Promise<PointsValues> {
  const groups = editableGroups(actor);
  if (!groups.length) throw aerr("notAuthorized");
  const allowed = new Set<string>(groups.flatMap((g) => [...POINT_GROUPS[g]]));
  const changes = Object.entries((patch ?? {}) as Record<string, unknown>);
  if (!changes.length) throw verr("noChangeRequested");
  for (const [k, n] of changes) {
    if (!(k in DEFAULT_POINTS)) throw verr("fieldRequiredOrInvalid");
    if (!allowed.has(k)) throw aerr("notAuthorized");
    const [lo, hi] = pointBounds(k as PointsKey);
    if (!Number.isInteger(n) || (n as number) < lo || (n as number) > hi) throw verr("fieldRequiredOrInvalid");
  }
  return db.$transaction(async (tx) => {
    const next = { ...(await pointsValues(tx)), ...(patch as Partial<PointsValues>) };
    if (next.passPerJuz < next.excellentPerJuz) throw verr("fieldRequiredOrInvalid");
    const row = await tx.setting.findFirst({ where: { programId: null, key: VALUES }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value: next } });
    else await tx.setting.create({ data: { key: VALUES, value: next } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Points", subjectId: VALUES, actorId: actor.id, payload: { key: VALUES, value: patch as Prisma.InputJsonValue } });
    return next;
  });
}
