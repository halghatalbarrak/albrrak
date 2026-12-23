/**
 * تعطيل الحلقة (§٣): بديلُ الحذف. الحلقة المعطَّلة لا تستقبل طلاباً جدداً ولا تُحسَب في
 * متابعة رفع المعلّمين، ويبقى طلابها وسجلّاتها كما هي. تُحفظ قائمةً في الإعدادات فلا تحتاج ترحيلاً.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { verr } from "./errors";

type Db = PrismaClient | Prisma.TransactionClient;
const KEY = "circles.disabled";

export async function getDisabledCircles(db: Db = prisma): Promise<Set<string>> {
  const row = await db.setting.findFirst({ where: { programId: null, key: KEY }, select: { value: true } });
  return new Set(Array.isArray(row?.value) ? (row.value as string[]) : []);
}

/** يُنادى قبل كلّ إسناد طالبٍ إلى حلقة. */
export async function assertCircleOpen(circleId: string, db: Db = prisma): Promise<void> {
  if ((await getDisabledCircles(db)).has(circleId)) throw verr("circleDisabled");
}

export async function setCircleDisabled(actorId: string, circleId: string, disabled: boolean, db: PrismaClient = prisma): Promise<void> {
  const circle = await db.circle.findUnique({ where: { id: circleId, deletedAt: null }, select: { nameAr: true } });
  if (!circle) throw verr("circleNotFound");
  await db.$transaction(async (tx) => {
    const ids = await getDisabledCircles(tx);
    if (ids.has(circleId) === disabled) return;
    if (disabled) ids.add(circleId);
    else ids.delete(circleId);
    const value = [...ids];
    const row = await tx.setting.findFirst({ where: { programId: null, key: KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value } });
    else await tx.setting.create({ data: { key: KEY, value } });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "Circle", entityId: circleId, actorId, label: `${circle.nameAr} — ${disabled ? "تعطيل" : "تفعيل"}` } });
  });
}
