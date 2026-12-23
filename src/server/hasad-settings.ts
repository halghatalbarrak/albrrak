import { Role, type Prisma, type PrismaClient } from "@prisma/client";

import { DEFAULT_HASAD_SETTINGS, HASAD_AUTO_EVENTS, HASAD_COUNTERS, type HasadSettings } from "@/lib/hasad-rating";
import { prisma } from "@/lib/prisma";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";

// إعدادات الحصاد ⚙ (§١٤): الحدث التلقائيّ، وأوزان تقدير الأوجه وعتباته، وعدد أوجه القرعة.

type Db = PrismaClient | Prisma.TransactionClient;
const KEY = "hasad.settings";

export async function getHasadSettings(db: Db = prisma): Promise<HasadSettings> {
  const row = await db.setting.findFirst({ where: { programId: null, key: KEY }, select: { value: true } });
  const v = (row?.value ?? {}) as Partial<HasadSettings>;
  return { ...DEFAULT_HASAD_SETTINGS, ...v, weights: { ...DEFAULT_HASAD_SETTINGS.weights, ...v.weights } };
}

const isNumber = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;

export async function setHasadSettings(
  actor: { id: string; roles: Role[] },
  patch: Partial<HasadSettings>,
  db: PrismaClient = prisma,
): Promise<HasadSettings> {
  if (!actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) throw aerr("notAuthorized");
  return db.$transaction(async (tx) => {
    const cur = await getHasadSettings(tx);
    const next: HasadSettings = {
      event: patch.event ?? cur.event,
      drawFaces: patch.drawFaces ?? cur.drawFaces,
      weights: { ...cur.weights, ...patch.weights },
      max: patch.max ?? cur.max,
    };
    const ok =
      HASAD_AUTO_EVENTS.includes(next.event) &&
      Number.isInteger(next.drawFaces) && next.drawFaces >= 1 && next.drawFaces <= 20 &&
      Object.keys(next.weights).length === HASAD_COUNTERS.length && HASAD_COUNTERS.every((k) => isNumber(next.weights[k], 100)) &&
      Array.isArray(next.max) && next.max.length === 3 && next.max.every((m) => isNumber(m, 100)) &&
      next.max[0] < next.max[1] && next.max[1] < next.max[2];
    if (!ok) throw verr("fieldRequiredOrInvalid");
    const value = next as unknown as Prisma.InputJsonValue;
    const row = await tx.setting.findFirst({ where: { programId: null, key: KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value } });
    else await tx.setting.create({ data: { key: KEY, value } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Hasad", subjectId: KEY, actorId: actor.id, payload: { key: KEY, value } });
    return next;
  });
}
