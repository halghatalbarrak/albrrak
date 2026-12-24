import { PointGrantSource, type Prisma, type PrismaClient } from "@prisma/client";

// إعادة نقاط رحلةٍ تحوّلت موافقتها إلى رفض (قرار المدير): حركةٌ موجبة جديدة بما دُفع كاملاً.
// الخصم الأوّل وسجلّ الشراء باقيان كما هما، وسجلّ التدقيق يربط الإعادة بالشراء.
type Db = PrismaClient | Prisma.TransactionClient;

/** بند الإعادة في دفتر النقاط — ليس كسباً، فلا يدخل «نقاط مُنحت». */
export const TRIP_REFUND_ITEM_ID = "system-trip-refund";
const REFUND_ACTION = "TRIP_REFUND";

/** يعيد ما دُفع ويرجعه (٠ للمجانيّ أو لما أُعيد من قبل). */
export async function refundTrip(tx: Prisma.TransactionClient, purchaseId: string, actorId: string): Promise<number> {
  const purchase = await tx.purchase.findUnique({ where: { id: purchaseId }, select: { studentId: true, pricePaid: true } });
  if (!purchase || purchase.pricePaid <= 0 || (await refundedPurchaseIds(tx, [purchaseId])).size) return 0;
  await tx.pointItem.upsert({
    where: { id: TRIP_REFUND_ITEM_ID },
    create: { id: TRIP_REFUND_ITEM_ID, nameAr: "إعادة نقاط رحلة", value: 1, grantSource: PointGrantSource.AUTO, active: true },
    update: {},
  });
  await tx.pointTransaction.create({
    data: { studentId: purchase.studentId, pointItemId: TRIP_REFUND_ITEM_ID, amount: purchase.pricePaid, grantSource: PointGrantSource.AUTO, grantedByUserId: actorId, note: "رفض وليّ الأمر بعد الموافقة" },
  });
  await tx.auditLog.create({ data: { action: REFUND_ACTION, entity: "Purchase", entityId: purchaseId, actorId, label: String(purchase.pricePaid) } });
  return purchase.pricePaid;
}

/** ما أُعيدت نقاطه من هذه المشتريات: ليس طلباً قائماً ولا إنفاقاً. */
export async function refundedPurchaseIds(db: Db, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.auditLog.findMany({ where: { action: REFUND_ACTION, entity: "Purchase", entityId: { in: ids } }, select: { entityId: true } });
  return new Set(rows.map((r) => r.entityId));
}
export async function withoutRefunded<T extends { id: string }>(db: Db, rows: T[]): Promise<T[]> {
  const refunded = await refundedPurchaseIds(db, rows.map((r) => r.id));
  return rows.filter((r) => !refunded.has(r.id));
}
