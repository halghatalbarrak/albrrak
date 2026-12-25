import { Role, type Prisma, type PrismaClient } from "@prisma/client";

import { DEFAULT_HASAD_SETTINGS, EMERGENCY_DELEGATES, type EmergencyDelegate, type HasadSettings } from "@/lib/hasad-rating";
import { prisma } from "@/lib/prisma";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";

// إعدادات الحصاد ⚙ (الحكم ١٠): أوجه القرعة، وخصم المحاولة الثالثة، ومن وُكّل بالحصاد الطارئ.

type Db = PrismaClient | Prisma.TransactionClient;
const KEY = "hasad.settings";
const CAPABILITY = "HASAD_EMERGENCY";
export const PENALTY_MAX = 100_000;

export async function getHasadSettings(db: Db = prisma): Promise<HasadSettings> {
  const row = await db.setting.findFirst({ where: { programId: null, key: KEY }, select: { value: true } });
  const v = (row?.value ?? {}) as Partial<HasadSettings>;
  return { drawFaces: v.drawFaces ?? DEFAULT_HASAD_SETTINGS.drawFaces, failPenalty: v.failPenalty ?? DEFAULT_HASAD_SETTINGS.failPenalty };
}

export async function getEmergencyDelegates(db: Db = prisma): Promise<EmergencyDelegate[]> {
  const rows = await db.permissionDelegation.findMany({ where: { capability: CAPABILITY, revokedAt: null }, select: { holderRole: true } });
  return EMERGENCY_DELEGATES.filter((r) => rows.some((x) => x.holderRole === r));
}

export async function setHasadSettings(
  actor: { id: string; roles: Role[] },
  patch: Partial<HasadSettings> & { delegates?: EmergencyDelegate[] },
  db: PrismaClient = prisma,
): Promise<HasadSettings & { delegates: EmergencyDelegate[] }> {
  if (!actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) throw aerr("notAuthorized");
  return db.$transaction(async (tx) => {
    const cur = await getHasadSettings(tx);
    const next: HasadSettings = { drawFaces: patch.drawFaces ?? cur.drawFaces, failPenalty: patch.failPenalty ?? cur.failPenalty };
    const within = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
    const delegatesOk = patch.delegates === undefined || (Array.isArray(patch.delegates) && patch.delegates.every((d) => EMERGENCY_DELEGATES.includes(d)));
    if (!within(next.drawFaces, 1, 20) || !within(next.failPenalty, 0, PENALTY_MAX) || !delegatesOk) throw verr("fieldRequiredOrInvalid");

    const value = next as unknown as Prisma.InputJsonValue;
    const row = await tx.setting.findFirst({ where: { programId: null, key: KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value } });
    else await tx.setting.create({ data: { key: KEY, value } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Hasad", subjectId: KEY, actorId: actor.id, payload: { key: KEY, value } });

    if (patch.delegates) {
      const now = await getEmergencyDelegates(tx);
      const [added, removed] = [patch.delegates.filter((d) => !now.includes(d)), now.filter((d) => !patch.delegates!.includes(d))];
      if (removed.length) await tx.permissionDelegation.updateMany({ where: { capability: CAPABILITY, holderRole: { in: removed }, revokedAt: null }, data: { revokedAt: new Date() } });
      if (added.length) await tx.permissionDelegation.createMany({ data: [...new Set(added)].map((holderRole) => ({ capability: CAPABILITY, holderRole, grantedBy: actor.id })) });
      if (added.length || removed.length) await emitEvent(tx, { type: "DELEGATION_CHANGED", subjectType: "Capability", subjectId: CAPABILITY, actorId: actor.id, payload: { added, removed } });
    }
    return { ...next, delegates: await getEmergencyDelegates(tx) };
  });
}
