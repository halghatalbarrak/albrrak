import { MarketItemApproval, MarketItemType, type Prisma, type PrismaClient } from "@prisma/client";

import { marketAr } from "@/i18n/ar/market";
import { DEFAULT_PRICING, pointsFor, type MarketPricing } from "@/lib/market-price";
import { prisma } from "@/lib/prisma";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { assertMarketAdmin, SHOWN } from "./market";

// إعدادات البيدر: الإضافة، والحدّ الأعلى، وميزانية السنة. تغييرها لا يمسّ جائزةً قائمة إلّا بـ«أعد التسعير».

type Db = PrismaClient | Prisma.TransactionClient;
const KEY = "market.pricing";

export async function getMarketPricing(db: Db = prisma): Promise<MarketPricing> {
  const row = await db.setting.findFirst({ where: { programId: null, key: KEY }, select: { value: true } });
  return { ...DEFAULT_PRICING, ...(row?.value as Partial<MarketPricing> | undefined) };
}

const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export async function setMarketPricing(actorId: string, patch: { [K in keyof MarketPricing]?: unknown }, db: PrismaClient = prisma): Promise<MarketPricing> {
  await assertMarketAdmin(actorId, db);
  return db.$transaction(async (tx) => {
    const cur = await getMarketPricing(tx);
    const next = { add: patch.add ?? cur.add, cap: patch.cap ?? cur.cap, budget: patch.budget ?? cur.budget };
    if (!whole(next.add, 0, 100_000) || !whole(next.cap, 1, 1_000_000) || !whole(next.budget, 0, 100_000_000)) throw verr("marketPricingInvalid");
    const value = next as MarketPricing;
    const row = await tx.setting.findFirst({ where: { programId: null, key: KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value: { ...value } } });
    else await tx.setting.create({ data: { key: KEY, value: { ...value } } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Market", subjectId: KEY, actorId, payload: { key: KEY, value: { ...value } } });
    return value;
  });
}

const AD_KEY = "market.ad";
export const AD_TEXT_MAX = 120;

/** عبارة إعلان الثمار، تكتبها الإدارة. */
export async function getAdText(db: Db = prisma): Promise<string> {
  const row = await db.setting.findFirst({ where: { programId: null, key: AD_KEY }, select: { value: true } });
  return typeof row?.value === "string" ? row.value : marketAr.adDefault;
}

export async function setAdText(actorId: string, text: unknown, db: PrismaClient = prisma): Promise<string> {
  await assertMarketAdmin(actorId, db);
  const value = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  if (!value || value.length > AD_TEXT_MAX) throw verr("marketAdTextInvalid");
  await db.$transaction(async (tx) => {
    const row = await tx.setting.findFirst({ where: { programId: null, key: AD_KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value } });
    else await tx.setting.create({ data: { key: AD_KEY, value } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Market", subjectId: AD_KEY, actorId, payload: { key: AD_KEY, value } });
  });
  return value;
}

export interface MarketBudget {
  budget: number;
  /** مجموع (السعر × الكمية) للمعروض من جوائز الإدارة. */
  cost: number;
  items: number;
  /** معروضةٌ بلا سعر بالريال: خارج المجموع. */
  unpriced: number;
  /** بلا كميةٍ محدّدة: حُسبت واحدة. */
  unlimited: number;
}

/** ما تكلّفه الجوائز المعروضة من ميزانية السنة. هدايا أولياء الأمور خارجها. */
export async function getMarketBudget(actorId: string, db: PrismaClient = prisma): Promise<MarketBudget> {
  await assertMarketAdmin(actorId, db);
  const [{ budget }, rows] = await Promise.all([
    getMarketPricing(db),
    db.marketItem.findMany({ where: { ...SHOWN, addedByUserId: null }, select: { priceRiyal: true, stock: true } }),
  ]);
  const priced = rows.filter((r) => r.priceRiyal !== null);
  return {
    budget, items: rows.length, unpriced: rows.length - priced.length,
    unlimited: priced.filter((r) => r.stock === null).length,
    cost: Math.round(priced.reduce((sum, r) => sum + r.priceRiyal! * (r.stock ?? 1), 0) * 100) / 100,
  };
}

export interface PriceChange { id: string; nameAr: string; priceRiyal: number; from: number; to: number }

/** ما تتغيّر نقاطه لو أُعيد التسعير الآن. ما لا سعر له بالريال لا يدخل. */
export async function listPriceChanges(actorId: string, db: Db = prisma): Promise<PriceChange[]> {
  await assertMarketAdmin(actorId, db);
  const [pricing, rows] = await Promise.all([
    getMarketPricing(db),
    db.marketItem.findMany({
      where: { deletedAt: null, itemType: MarketItemType.PRODUCT, approvalStatus: MarketItemApproval.APPROVED, priceRiyal: { not: null } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, nameAr: true, priceRiyal: true, pricePoints: true },
    }),
  ]);
  return rows
    .map((r) => ({ id: r.id, nameAr: r.nameAr, priceRiyal: r.priceRiyal!, from: r.pricePoints, to: pointsFor(r.priceRiyal!, pricing) }))
    .filter((r) => r.from !== r.to);
}

/** يعيد تسعير ما أكّدته الإدارة كما عُرض عليها تماماً؛ فإن تغيّر شيءٌ بعد العرض لم يُغيَّر شيء. */
export async function repriceItems(actorId: string, confirmed: unknown, db: PrismaClient = prisma): Promise<number> {
  await assertMarketAdmin(actorId, db);
  if (!Array.isArray(confirmed) || !confirmed.length) throw verr("marketRepriceNothing");
  return db.$transaction(async (tx) => {
    const now = new Map((await listPriceChanges(actorId, tx)).map((c) => [c.id, c]));
    for (const c of confirmed as Partial<PriceChange>[]) {
      const change = now.get(String(c?.id));
      if (!change || change.from !== c.from || change.to !== c.to) throw verr("marketRepriceStale");
      const { count } = await tx.marketItem.updateMany({ where: { id: change.id, pricePoints: change.from }, data: { pricePoints: change.to } });
      if (!count) throw verr("marketRepriceStale");
      await tx.auditLog.create({ data: { action: "UPDATE", entity: "MarketItem", entityId: change.id, actorId, label: change.nameAr } });
    }
    await emitEvent(tx, { type: "MARKET_REPRICED", subjectType: "Market", subjectId: KEY, actorId, payload: { count: confirmed.length } });
    return confirmed.length;
  });
}
