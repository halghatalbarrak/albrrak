import { idsIn } from "./admin-modes";
import { randomInt } from "node:crypto";

import {
  GuardianLinkStatus,
  MarketAudience,
  MarketItemApproval,
  MarketItemType,
  MarketScope,
  PointGrantSource,
  ProgramKey,
  PurchaseRequestStatus,
  Role,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";

import { pointsFor } from "@/lib/market-price";
import { getBalance } from "./economy";
import { emitEvent } from "./events";
import { withoutRefunded } from "./trip-refund";
import { getMarketPricing } from "./market-settings";
import { verr, aerr } from "./errors";

// ═══════════════ الاقتصاد — السوق الحقيقيّ بالكود (م٦ب) ═══════════════
//
// ECONOMY_RULES.md الركن ٢. **القواعد المطلقة في الخادم لا الواجهة** (DESIGN §٢):
//   • إدارة السلع (إضافة/تعديل/تعطيل — لا حذف): الإدارة وحدها (كإدارة بنود م٦أ).
//   • كود الطالب: يطلبه الطالب أو وليّه فقط؛ متغيّرٌ لحظيّ ينتهي بعد ~٥ دقائق، يُستعمل مرّةً.
//   • البيع: SELLER **وحده** يملكه. يُتحقَّق الكود (صالح/غير منتهٍ/غير مستعمل)، ثمّ يُعرَض
//     اسم الطالب ورصيده **فقط** (لا سجلّه التعليميّ)، ثمّ يُخصَم السعر المثبّت (البائع لا
//     يُدخل السعر): تحقّقٌ من الرصيد والتفعيل والمخزون ← حركةٌ سالبةٌ في دفتر م٦أ +
//     Purchase + وسمُ الكود مستعملًا + إنقاص المخزون — كلّه في معاملةٍ ذرّيّة.
//
// **لا رصيد منفصل:** الخصم حركةٌ في PointTransaction (دفتر م٦أ)، فالرصيد يبقى SUM(amount).
// لا نمسّ جدول م٦أ ولا منطقه — نكتب فيه فحسب عبر «بند نظاميّ» يُنشأ بـupsert (يبقى بعد
// تصفير الاختبارات). الحركة grantSource=AUTO (خصمٌ آليٌّ على البيع)، grantedالبائع.

const ADMIN_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

// بندٌ نظاميّ (م٦أ) يجمع كلّ خصوم السوق تحت مسمّى واحد في الدفتر — قيمته لقطةٌ per-txn،
// فقيمة البند نفسها لا تُستعمل (AUTO ⟵ لا يُمنح يدويًّا). يُنشأ بـupsert عند أوّل بيع.
const MARKET_ITEM_ID = "system-market-purchase";
const MARKET_ITEM_NAME = "جَنْي من البيدر";

const CODE_TTL_MS = 5 * 60 * 1000; // ~٥ دقائق
const CODE_LENGTH = 6;
// أبجديّةٌ غير ملتبسة (بلا O/0/I/1/L) — تُقرأ وتُدخَل بلا خطأ على شاشة البيع.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function isAdmin(roles: Role[]): boolean {
  return roles.some((r) => ADMIN_ROLES.includes(r));
}

/** يرمي AuthorizationError إن لم يكن الفاعل من كادر الإدارة (كإدارة بنود م٦أ). */
export async function assertMarketAdmin(actorId: string, db: PrismaClient | Prisma.TransactionClient): Promise<Role[]> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!isAdmin(actor.roles)) {
    throw aerr("marketManageAdminsOnly");
  }
  return actor.roles;
}

/** يرمي AuthorizationError إن لم يكن الفاعل بائعًا (Role.SELLER)، ويعيد أدواره. */
async function assertSeller(actorId: string, db: PrismaClient): Promise<Role[]> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!actor.roles.includes(Role.SELLER)) {
    throw aerr("marketPickSellerOnly");
  }
  return actor.roles;
}

// ═══════════════ إدارة السلع (CRUD — للإدارة، لا حذف) ═══════════════

export interface MarketItemInput {
  nameAr: string;
  pricePoints: number;
  imageUrl?: string | null;
  stock?: number | null;
  // ج-١٢ب
  descriptionAr?: string;
  sortOrder?: number;
  imageUrls?: string[];
  categoryId?: string | null;
  scope?: MarketScope;
  /** السعر بالريال — للإدارة وحدها. */
  priceRiyal?: number | null;
}

/** السعر بالريال: فارغٌ أو موجبٌ بهللتين. */
export function validRiyal(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 1_000_000) throw verr("marketRiyalInvalid");
  return Math.round(v * 100) / 100;
}

/** يتحقّق من صحّة حقول السلعة (السعر عددٌ موجب، والمخزون null أو صفرٌ فأكثر). */
function validateItemInput(input: MarketItemInput): {
  nameAr: string;
  pricePoints: number;
  imageUrl: string | null;
  stock: number | null;
  descriptionAr: string;
  sortOrder: number;
  imageUrls: string[];
  categoryId: string | null;
  scope: MarketScope;
  priceRiyal: number | null;
} {
  const nameAr = input.nameAr?.trim();
  if (!nameAr) throw verr("marketItemNameRequired");
  if (!Number.isInteger(input.pricePoints) || input.pricePoints < 1) {
    throw verr("marketValuePositiveInt");
  }
  let stock: number | null = null;
  if (input.stock != null) {
    if (!Number.isInteger(input.stock) || input.stock < 0) {
      throw verr("marketStockNonNegOrEmpty");
    }
    stock = input.stock;
  }
  const imageUrl = input.imageUrl?.trim() || null;
  const descriptionAr = typeof input.descriptionAr === "string" ? input.descriptionAr.trim() : "";
  const sortOrder = typeof input.sortOrder === "number" && Number.isInteger(input.sortOrder) ? input.sortOrder : 0;
  const imageUrls = Array.isArray(input.imageUrls)
    ? input.imageUrls.filter((u): u is string => typeof u === "string" && u.trim() !== "").slice(0, 4)
    : [];
  const categoryId = typeof input.categoryId === "string" && input.categoryId.trim() !== "" ? input.categoryId.trim() : null;
  const scope: MarketScope = (input.scope && Object.values(MarketScope).includes(input.scope)) ? input.scope : MarketScope.ALL;
  return { nameAr, pricePoints: input.pricePoints, imageUrl, stock, descriptionAr, sortOrder, imageUrls, categoryId, scope, priceRiyal: validRiyal(input.priceRiyal) };
}

export async function createMarketItem(
  actorId: string,
  input: MarketItemInput,
  db: PrismaClient = prisma,
) {
  await assertMarketAdmin(actorId, db);
  const data = validateItemInput(input);
  const item = await db.$transaction(async (tx) => {
    const created = await tx.marketItem.create({ data });
    await tx.auditLog.create({ data: { action: "CREATE", entity: "MarketItem", entityId: created.id, actorId, label: created.nameAr } });
    return created;
  });
  await emitEvent(db, {
    type: "MARKET_ITEM_CREATED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId,
    payload: { nameAr: item.nameAr, pricePoints: item.pricePoints },
  });
  return item;
}

export async function updateMarketItem(
  actorId: string,
  itemId: string,
  input: MarketItemInput,
  db: PrismaClient = prisma,
) {
  await assertMarketAdmin(actorId, db);
  const existing = await db.marketItem.findUnique({ where: { id: itemId }, select: { id: true } });
  if (!existing) throw verr("marketItemNotFound");
  const data = validateItemInput(input);
  const item = await db.$transaction(async (tx) => {
    const updated = await tx.marketItem.update({ where: { id: itemId }, data });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "MarketItem", entityId: itemId, actorId, label: updated.nameAr } });
    return updated;
  });
  await emitEvent(db, {
    type: "MARKET_ITEM_UPDATED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId,
    payload: { pricePoints: item.pricePoints, stock: item.stock },
  });
  return item;
}

/** تعطيل/تفعيل سلعة — لا حذف (ECONOMY_RULES الركن ٢). */
export async function setMarketItemActive(
  actorId: string,
  itemId: string,
  active: boolean,
  db: PrismaClient = prisma,
) {
  await assertMarketAdmin(actorId, db);
  const existing = await db.marketItem.findUnique({ where: { id: itemId }, select: { id: true, nameAr: true } });
  if (!existing) throw verr("marketItemNotFound");
  const item = await db.$transaction(async (tx) => {
    const updated = await tx.marketItem.update({ where: { id: itemId }, data: { active } });
    await tx.auditLog.create({ data: { action: active ? "ENABLE" : "DISABLE", entity: "MarketItem", entityId: itemId, actorId, label: existing.nameAr } });
    return updated;
  });
  await emitEvent(db, {
    type: active ? "MARKET_ITEM_ENABLED" : "MARKET_ITEM_DISABLED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId,
  });
  return item;
}

export async function softDeleteMarketItem(
  actorId: string,
  itemId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  await assertMarketAdmin(actorId, db);
  const item = await db.marketItem.findUnique({ where: { id: itemId }, select: { id: true, nameAr: true, deletedAt: true } });
  if (!item) throw verr("marketItemNotFound");
  if (item.deletedAt) throw verr("marketItemAlreadyDeleted");
  const now = new Date();
  await db.$transaction([
    db.marketItem.update({ where: { id: itemId }, data: { deletedAt: now, deletedById: actorId } }),
    db.auditLog.create({ data: { action: "DELETE", entity: "MarketItem", entityId: itemId, actorId, label: item.nameAr } }),
  ]);
}

export interface AdminMarketItem extends SellableItem {
  sortOrder: number;
  scope: MarketScope;
  active: boolean;
  priceRiyal: number | null;
  /** هديةٌ من وليّ أمر: لا تُحسب من ميزانية الإدارة. */
  fromGuardian: boolean;
  /** خاصّةٌ بطالبٍ أو بحلقة: اسمه أو اسمها. */
  only: string | null;
}

/** كلّ الجوائز المعتمَدة (المفعّلة أوّلًا) — لشاشة الإدارة. وما ينتظر أو رُفض من الهدايا في قائمتها. */
export async function listMarketItems(actorId: string, db: PrismaClient = prisma): Promise<AdminMarketItem[]> {
  await assertMarketAdmin(actorId, db);
  const rows = await db.marketItem.findMany({
    where: { deletedAt: null, approvalStatus: MarketItemApproval.APPROVED, itemType: MarketItemType.PRODUCT },
    orderBy: [{ active: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    select: { ...ITEM_SELECT, sortOrder: true, scope: true, active: true, priceRiyal: true, addedByUserId: true, targetStudentId: true, audienceCircleId: true },
  });
  const only = await audienceNames(rows, db);
  return (await withCategory(rows, db)).map(({ addedByUserId, targetStudentId, audienceCircleId, ...r }) => ({ ...r, fromGuardian: !!addedByUserId, only: only({ targetStudentId, audienceCircleId }) }));
}

type Audience = { targetStudentId: string | null; audienceCircleId: string | null };
/** لمن هي: اسم الطالب أو الحلقة، أو null لغير الخاصّة. */
async function audienceNames(rows: Audience[], db: PrismaClient): Promise<(r: Audience) => string | null> {
  const [students, circles] = await Promise.all([
    db.student.findMany({ where: { id: { in: rows.flatMap((r) => r.targetStudentId ?? []) } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.circle.findMany({ where: { id: { in: rows.flatMap((r) => r.audienceCircleId ?? []) } }, select: { id: true, nameAr: true } }),
  ]);
  const name = new Map([...students.map((x) => [x.id, x.user.nameAsInId] as const), ...circles.map((c) => [c.id, c.nameAr] as const)]);
  return (r) => { const id = r.targetStudentId ?? r.audienceCircleId; return id && (name.get(id) ?? "—"); };
}

export interface SellableItem {
  id: string;
  nameAr: string;
  descriptionAr: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePoints: number;
  stock: number | null;
  categoryId: string | null;
  category: string | null;
}

const ITEM_SELECT = { id: true, nameAr: true, descriptionAr: true, imageUrl: true, imageUrls: true, pricePoints: true, stock: true, categoryId: true } satisfies Prisma.MarketItemSelect;

/** ما يُعرض في البيدر الآن: جائزةٌ معتمَدةٌ مفعّلةٌ حُدّدت نقاطها ولم تنفد. */
export const SHOWN = {
  active: true, deletedAt: null, itemType: MarketItemType.PRODUCT, approvalStatus: MarketItemApproval.APPROVED, pricePoints: { gt: 0 },
  AND: [{ OR: [{ stock: null }, { stock: { gt: 0 } }] }],
} satisfies Prisma.MarketItemWhereInput;
/** لمن يشاهد فقط: بلا هديةٍ خاصّةٍ بطالبٍ أو بحلقة. */
const OPEN = { ...SHOWN, targetStudentId: null, audienceCircleId: null } satisfies Prisma.MarketItemWhereInput;

const showItems = async (where: Prisma.MarketItemWhereInput, db: PrismaClient, categoryId?: string | null): Promise<SellableItem[]> =>
  withCategory(await db.marketItem.findMany({ where: { ...where, ...(categoryId ? { categoryId } : {}) }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: ITEM_SELECT }), db);

/** اسم التصنيف مع كلّ ثمرة: منه أيقونتها إن لم تُرفع لها صورة. */
async function withCategory<T extends { categoryId: string | null }>(rows: T[], db: PrismaClient): Promise<(T & { category: string | null })[]> {
  const name = new Map((await db.marketItemCategory.findMany({ where: { id: { in: rows.flatMap((r) => r.categoryId ?? []) } }, select: { id: true, nameAr: true } })).map((c) => [c.id, c.nameAr]));
  return rows.map((r) => ({ ...r, category: (r.categoryId && name.get(r.categoryId)) || null }));
}

/** ما في البيدر لغير طالبٍ بعينه — للبائع قبل تحديد الطالب. */
export async function listSellableItems(actorId: string, db: PrismaClient = prisma): Promise<SellableItem[]> {
  await assertSeller(actorId, db);
  return showItems(OPEN, db);
}

/**
 * بيدر طالبٍ بعينه للبائع بعد تحديده بالرمز: الثمرات المعتمَدة المتاحة التي يحقّ لهذا
 * الطالب جَنْيُها — العامّة + الموجَّهة إليه وحده. (المصدر addedالبائع لا يُعرَض.)
 */
export async function listSellableItemsForStudent(
  sellerUserId: string,
  studentId: string,
  db: PrismaClient = prisma,
): Promise<SellableItem[]> {
  await assertSeller(sellerUserId, db);
  return bidderItems(studentId, db);
}

/**
 * بيدر الطالب — القاعدة الواحدة للعرض والجَنْي معاً: ما للجميع، وما لجانبه (الحلقات أو مُدَّكِر)،
 * وهديته الخاصّة، وهدية حلقته. وما عداها لا يراه ولا يجنيه.
 */
async function baydarOf(studentId: string, db: PrismaClient | Prisma.TransactionClient): Promise<Prisma.MarketItemWhereInput> {
  const rows = await db.enrollment.findMany({ where: { studentId, endedAt: null }, select: { circleId: true, program: { select: { key: true } } } });
  const hafiz = (r: (typeof rows)[number]) => r.program?.key === ProgramKey.MUDDAKIR;
  return {
    ...SHOWN,
    scope: { in: [MarketScope.ALL, ...(rows.some(hafiz) ? [MarketScope.MUDDAKIR] : []), ...(rows.some((r) => !hafiz(r)) ? [MarketScope.CIRCLES] : [])] },
    AND: [
      ...SHOWN.AND,
      { OR: [{ targetStudentId: null }, { targetStudentId: studentId }] },
      { OR: [{ audienceCircleId: null }, { audienceCircleId: { in: rows.flatMap((r) => (hafiz(r) ? [] : r.circleId ?? [])) } }] },
    ],
  };
}

/** لا يُرجِع من أهداها ولا سعرها بالريال (خصوصيّة المصدر — ECONOMY_RULES الركن ٢-ب). */
const bidderItems = async (studentId: string, db: PrismaClient, categoryId?: string | null): Promise<SellableItem[]> =>
  showItems(await baydarOf(studentId, db), db, categoryId);

/** الثمرة إن حُقّ لهذا الطالب جَنْيُها الآن، وإلّا سببُ المنع. كلّ مسارات الجَنْي تمرّ من هنا. */
async function pickable(marketItemId: string, studentId: string, db: PrismaClient | Prisma.TransactionClient) {
  const item = await db.marketItem.findUnique({ where: { id: marketItemId } });
  if (!item || item.deletedAt) throw verr("marketItemNotFound");
  if (!item.active) throw verr("marketItemDisabled");
  if (item.approvalStatus !== MarketItemApproval.APPROVED) throw verr("marketItemNotApproved");
  if (item.pricePoints < 1) throw verr("marketPointsUnset");
  if (item.stock != null && item.stock <= 0) throw verr("marketStockOut");
  if (!(await db.marketItem.count({ where: { AND: [{ id: item.id }, await baydarOf(studentId, db)] } }))) throw verr("marketItemNotInStudentBaydar");
  return item;
}

// ═══════════════ كود الطالب المتغيّر (الطالب أو وليّه) ═══════════════

/** يولّد كودًا قصيرًا عشوائيًّا من الأبجديّة غير الملتبسة. */
function newCode(): string {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

/**
 * يحسم الطالب المستهدف لطلب الكود: الطالب نفسه، أو وليٌّ نشطٌ عليه (GuardianLink ACTIVE).
 * دون ١٣ لا حساب له (م٤)، فوليّه هو من يُظهر كودَه — ولذا نقبل studentId من الوليّ.
 */
export async function resolveCodeTarget(
  callerUserId: string,
  studentId: string | undefined,
  db: PrismaClient,
): Promise<string> {
  if (studentId) {
    const s = await db.student.findUnique({ where: { id: studentId }, select: { id: true, userId: true } });
    if (!s) throw verr("studentNotFound");
    if (s.userId === callerUserId) return s.id;
    const link = await db.guardianLink.findFirst({
      where: { guardianId: callerUserId, studentId, status: GuardianLinkStatus.ACTIVE },
      select: { id: true },
    });
    if (!link) throw aerr("marketNoCodeRequestForStudent");
    return s.id;
  }
  const u = await db.user.findUnique({ where: { id: callerUserId }, select: { student: { select: { id: true } } } });
  if (!u?.student) throw verr("marketNoStudentRecord");
  return u.student.id;
}

export interface IssuedCode {
  code: string;
  expiresAt: Date;
}

/**
 * يطلب كودًا للطالب (نفسه أو وليّه). كودٌ متغيّرٌ لحظيّ ينتهي بعد ~٥ دقائق، يُستعمل مرّةً.
 * التكرار مسموح (يتجدّد)؛ الأكواد القديمة تنتهي بمضيّ الوقت. تصادم الكود ⟵ إعادة توليد.
 */
export async function requestStudentCode(
  callerUserId: string,
  studentId: string | undefined,
  db: PrismaClient = prisma,
): Promise<IssuedCode> {
  const target = await resolveCodeTarget(callerUserId, studentId, db);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const row = await db.studentCode.create({
        data: { studentId: target, code: newCode(), expiresAt },
        select: { code: true, expiresAt: true },
      });
      return { code: row.code, expiresAt: row.expiresAt };
    } catch (e) {
      // تصادم فريد على code ⟵ أعِد التوليد. أيّ خطأٍ آخر يُرمى.
      if ((e as { code?: string }).code === "P2002") continue;
      throw e;
    }
  }
  throw verr("marketCodeGenFailed");
}

// ═══════════════ بحث الكود (البائع: اسمٌ ورصيدٌ فقط) ═══════════════

export interface CodeLookup {
  studentId: string;
  name: string;
  balance: number;
}

/**
 * يتحقّق الكود ويعيد اسم الطالب ورصيده **فقط** — لا سجلّه التعليميّ (خصوصيّة الطالب،
 * DESIGN §٢/§٤: البائع من خارج الكادر يرى الاسم والرصيد لا غير). للبائع وحده.
 */
export async function lookupStudentByCode(
  sellerUserId: string,
  rawCode: string,
  db: PrismaClient = prisma,
): Promise<CodeLookup> {
  await assertSeller(sellerUserId, db);
  const code = rawCode?.trim().toUpperCase();
  if (!code) throw verr("marketEnterCode");

  const row = await db.studentCode.findUnique({
    where: { code },
    select: { studentId: true, usedAt: true, expiresAt: true },
  });
  if (!row) throw verr("marketCodeInvalid");
  if (row.usedAt) throw verr("marketCodeUsed");
  if (row.expiresAt.getTime() < Date.now()) throw verr("marketCodeExpired");

  const student = await db.student.findUnique({
    where: { id: row.studentId },
    select: { id: true, user: { select: { nameAsInId: true } } },
  });
  if (!student) throw verr("studentNotFound");

  return {
    studentId: student.id,
    name: student.user.nameAsInId,
    balance: await getBalance(student.id, db),
  };
}

// ═══════════════ عمليّة البيع (SELLER وحده — ذرّيّة) ═══════════════

export interface SellArgs {
  sellerUserId: string;
  code: string;
  marketItemId: string;
}

export interface SellResult {
  purchaseId: string;
  itemName: string;
  pricePaid: number;
  balanceAfter: number;
}

/**
 * يبيع سلعةً لطالبٍ بكوده. كلّ القواعد المطلقة تُفحص داخل معاملةٍ واحدة (تمنع البيع المزدوج
 * والصرف الزائد والتسابق على المخزون): الكود صالحٌ غير منتهٍ غير مستعمل · السلعة مفعّلة ·
 * المخزون متاح · الرصيد يكفي السعر المثبّت. البائع لا يُدخل السعر.
 */
export async function sellToStudentByCode(args: SellArgs, db: PrismaClient = prisma): Promise<SellResult> {
  await assertSeller(args.sellerUserId, db);
  const code = args.code?.trim().toUpperCase();
  if (!code) throw verr("marketEnterCode");

  return db.$transaction(async (tx) => {
    // ١) الكود صالح؟
    const codeRow = await tx.studentCode.findUnique({
      where: { code },
      select: { id: true, studentId: true, usedAt: true, expiresAt: true },
    });
    if (!codeRow) throw verr("marketCodeInvalid");
    if (codeRow.usedAt) throw verr("marketCodeUsed");
    if (codeRow.expiresAt.getTime() < Date.now()) {
      throw verr("marketCodeExpired");
    }

    // ٢) الثمرة مفعّلة · معتمَدة · في بيدر هذا الطالب · والمخزون متاح؟
    const item = await pickable(args.marketItemId, codeRow.studentId, tx);

    // ٣) الرصيد يكفي السعر المثبّت؟ (الرصيد = SUM(amount) — دفتر م٦أ نفسه، داخل المعاملة)
    const agg = await tx.pointTransaction.aggregate({
      where: { studentId: codeRow.studentId },
      _sum: { amount: true },
    });
    const balance = agg._sum.amount ?? 0;
    if (balance < item.pricePoints) throw verr("marketInsufficientBalance");

    // ٤) وسمُ الكود مستعملًا — محميٌّ من السباق (لا يُستعمل إلا إن كان لم يُستعمل بعد).
    const usedNow = await tx.studentCode.updateMany({
      where: { id: codeRow.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (usedNow.count === 0) throw verr("marketCodeUsed");

    // ٥) إنقاص المخزون — محميٌّ من السباق (لا يُنقَص إن نفد بين الفحص والكتابة).
    if (item.stock != null) {
      const dec = await tx.marketItem.updateMany({
        where: { id: item.id, stock: { gt: 0 } },
        data: { stock: { decrement: 1 } },
      });
      if (dec.count === 0) throw verr("marketStockOut");
    }

    // ٦) الخصم في دفتر م٦أ عبر البند النظاميّ (upsert — يبقى بعد تصفير الاختبارات).
    await tx.pointItem.upsert({
      where: { id: MARKET_ITEM_ID },
      create: {
        id: MARKET_ITEM_ID,
        nameAr: MARKET_ITEM_NAME,
        value: -1, // لقطةٌ per-txn تُستعمل لا هذه؛ AUTO ⟵ لا يُمنح يدويًّا
        grantSource: PointGrantSource.AUTO,
        active: true,
      },
      update: {},
    });
    const txn = await tx.pointTransaction.create({
      data: {
        studentId: codeRow.studentId,
        pointItemId: MARKET_ITEM_ID,
        amount: -item.pricePoints, // خصمٌ سالب — لقطةٌ تاريخيّة للسعر
        grantSource: PointGrantSource.AUTO,
        grantedByUserId: args.sellerUserId, // من أجرى البيع
        note: `جَنْي: ${item.nameAr}`,
      },
    });

    // ٧) سجلّ الشراء
    const purchase = await tx.purchase.create({
      data: {
        studentId: codeRow.studentId,
        marketItemId: item.id,
        pricePaid: item.pricePoints,
        sellerUserId: args.sellerUserId,
        pointTransactionId: txn.id,
      },
    });

    await emitEvent(tx, {
      type: "MARKET_PURCHASE",
      subjectType: "Student",
      subjectId: codeRow.studentId,
      actorId: args.sellerUserId,
      payload: { marketItemId: item.id, pricePaid: item.pricePoints, purchaseId: purchase.id },
    });

    return {
      purchaseId: purchase.id,
      itemName: item.nameAr,
      pricePaid: item.pricePoints,
      balanceAfter: balance - item.pricePoints,
    };
  });
}

// ═══════════════ عرضٌ للوليّ: أبناؤه (لإظهار أكوادهم) ═══════════════

export interface GuardedStudent {
  studentId: string;
  name: string;
  /** في مُدَّكِر: رحلته لا يراها وليّ الأمر. */
  hafiz: boolean;
}

/** الطلاب الذين يلي عليهم المستخدم (روابط نشطة) — لإظهار كود كلٍّ منهم في «صفحتي». */
export async function listGuardedStudents(
  userId: string,
  db: PrismaClient = prisma,
): Promise<GuardedStudent[]> {
  const links = await db.guardianLink.findMany({
    where: { guardianId: userId, status: GuardianLinkStatus.ACTIVE },
    select: { student: { select: { id: true, user: { select: { nameAsInId: true } } } } },
  });
  const huffaz = await idsIn("muddakir", links.map((l) => l.student.id), db);
  return links
    .map((l) => ({ studentId: l.student.id, name: l.student.user.nameAsInId, hafiz: huffaz.has(l.student.id) }))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

// ═══════════════ هدايا وليّ الأمر (م٦ب-٢) — ECONOMY_RULES الركن ٢-ب ═══════════════
//
// امتدادٌ لنموذج الثمرة — لا نظام جديد. القواعد المطلقة في الخادم:
//   • الإضافة: GUARDIAN وحده، ولأبنائه المرتبطين به فقط (الموجَّهة)؛ تبدأ PENDING.
//   • العرض للطالب: العامّة المعتمَدة + الموجَّهة إليه المعتمَدة فقط — بلا كشف المصدر.
//   • الاعتماد: الإدارة تثبّت القيمة (من المقترحة أو تعدّلها) ← APPROVED، أو REJECTED.
//   • الجَنْي: بنفس المسار (sellToStudentByCode) — يحترم الاعتماد والتوجيه (حارسٌ في الخادم).

/** يرمي AuthorizationError إن لم يكن الفاعل وليَّ أمر (Role.GUARDIAN). */
async function assertGuardian(actorId: string, db: PrismaClient): Promise<void> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!actor.roles.includes(Role.GUARDIAN)) {
    throw aerr("marketAddByGuardian");
  }
}

export interface GuardianGiftInput {
  nameAr: string;
  /** سعرها بالريال إن عرفه: منه تُقترح النقاط على الإدارة. */
  priceRiyal?: number | null;
  /** العدد الذي يُحضره؛ واحدةٌ ما لم يذكر. */
  stock?: number | null;
  imageUrl?: string | null;
  /** لمن هي: ابنه، أو حلقةٌ بعينها، أو لا هذا ولا ذاك فلكلّ الطلاب. */
  targetStudentId?: string | null;
  circleId?: string | null;
}

/** حلقاتٌ يُهدى إليها: المفتوحة. */
export const giftCircles = (db: PrismaClient = prisma): Promise<{ id: string; nameAr: string }[]> =>
  db.circle.findMany({ where: { deletedAt: null }, orderBy: { nameAr: "asc" }, select: { id: true, nameAr: true } });

/** وليّ الأمر يهدي جائزةً: تبدأ PENDING فلا يراها أحدٌ من الطلاب، والإدارة وحدها تحدّد نقاطها. */
export async function addGuardianGift(
  guardianUserId: string,
  input: GuardianGiftInput,
  db: PrismaClient = prisma,
) {
  await assertGuardian(guardianUserId, db);

  const nameAr = input.nameAr?.trim();
  if (!nameAr) throw verr("marketItemNameRequired");
  const priceRiyal = validRiyal(input.priceRiyal);
  const stock = input.stock ?? 1;
  if (!Number.isInteger(stock) || stock < 1 || stock > 1000) throw verr("marketStockPositive");
  const imageUrl = input.imageUrl?.trim() || null;
  const targetStudentId = input.targetStudentId || null, audienceCircleId = input.circleId || null;
  if (targetStudentId && audienceCircleId) throw verr("fieldRequiredOrInvalid");

  if (targetStudentId) {
    // لا بدّ من ولايةٍ نشطةٍ على هذا الطالب (رفضُ «لغير ابنه»).
    const link = await db.guardianLink.findFirst({
      where: { guardianId: guardianUserId, studentId: targetStudentId, status: GuardianLinkStatus.ACTIVE },
      select: { id: true },
    });
    if (!link) throw aerr("marketNoAddForStudent");
  }
  if (audienceCircleId && !(await db.circle.count({ where: { id: audienceCircleId, deletedAt: null } }))) throw verr("circleNotFound");

  const suggested = priceRiyal === null ? null : pointsFor(priceRiyal, await getMarketPricing(db));
  const item = await db.marketItem.create({
    data: {
      nameAr, imageUrl, priceRiyal, stock,
      pricePoints: suggested ?? 0, // لا يُعرض ولا يُجنى به قبل أن تحدّده الإدارة
      proposedPricePoints: suggested,
      addedByUserId: guardianUserId, donorGuardianId: guardianUserId,
      targetStudentId, audienceCircleId, audience: audienceCircleId ? MarketAudience.CIRCLE : null,
      approvalStatus: MarketItemApproval.PENDING,
    },
  });
  await emitEvent(db, {
    type: "GUARDIAN_GIFT_PROPOSED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId: guardianUserId,
    payload: { proposedPricePoints: suggested, targetStudentId, audienceCircleId },
  });
  return item;
}

export interface GuardianGift { id: string; nameAr: string; imageUrl: string | null; imageUrls: string[]; status: MarketItemApproval; reason: string | null; only: string | null; createdAt: Date }

/** هدايا وليّ الأمر نفسه وحال كلٍّ منها، الأحدث أوّلاً. */
export async function listGuardianGifts(guardianUserId: string, db: PrismaClient = prisma): Promise<GuardianGift[]> {
  await assertGuardian(guardianUserId, db);
  const rows = await db.marketItem.findMany({
    where: { addedByUserId: guardianUserId, deletedAt: null }, orderBy: { createdAt: "desc" },
    select: { id: true, nameAr: true, imageUrl: true, imageUrls: true, approvalStatus: true, rejectReason: true, targetStudentId: true, audienceCircleId: true, createdAt: true },
  });
  const only = await audienceNames(rows, db);
  return rows.map((r) => ({ id: r.id, nameAr: r.nameAr, imageUrl: r.imageUrl, imageUrls: r.imageUrls, status: r.approvalStatus, reason: r.rejectReason, only: only(r), createdAt: r.createdAt }));
}

/**
 * بيدر طالبٍ لعرضه للطالب نفسه أو وليّه (نافذةٌ لا جَنْي): الثمرات المعتمَدة المتاحة له.
 * ومن لا سجلّ طالبٍ له يشاهد المعروض للطلاب عامّةً، بلا هديةٍ خاصّة.
 * **لا يكشف المصدر** (addedBy) للطالب — خصوصيّة الركن ٢-ب. الوصول: الطالب أو وليٌّ نشط.
 */
export async function listBidderForStudent(
  viewerUserId: string,
  studentId: string | undefined,
  categoryId?: string | null,
  db: PrismaClient = prisma,
): Promise<SellableItem[]> {
  if (studentId) {
    const caller = await db.user.findUnique({ where: { id: viewerUserId }, select: { roles: true } });
    if (caller && isAdmin(caller.roles)) {
      const s = await db.student.findUnique({ where: { id: studentId }, select: { id: true } });
      if (!s) throw verr("studentNotFound");
      return bidderItems(s.id, db, categoryId);
    }
  }
  if (!studentId && !(await db.student.count({ where: { userId: viewerUserId } }))) return showItems(OPEN, db, categoryId);
  const target = await resolveCodeTarget(viewerUserId, studentId, db); // الطالب نفسه أو وليٌّ نشط
  return bidderItems(target, db, categoryId);
}

export interface PendingGift {
  id: string;
  nameAr: string;
  imageUrl: string | null;
  imageUrls: string[];
  priceRiyal: number | null;
  /** المقترح من السعر بالإعدادات الحاليّة. */
  suggestedPoints: number | null;
  stock: number | null;
  /** اسم الابن أو الحلقة؛ null = لكلّ الطلاب. */
  only: string | null;
  audience: "STUDENT" | "CIRCLE" | "ALL";
  proposedByName: string | null; // للإدارة وحدها — لا يظهر لطالبٍ أبدًا
  createdAt: Date;
}

/** هدايا أولياء الأمور المنتظرة — لشاشة الإدارة، مع مُهديها ولمن هي. */
export async function listPendingGuardianGifts(
  actorId: string,
  db: PrismaClient = prisma,
): Promise<PendingGift[]> {
  await assertMarketAdmin(actorId, db);
  const rows = await db.marketItem.findMany({
    where: { approvalStatus: MarketItemApproval.PENDING, deletedAt: null },
    orderBy: { createdAt: "desc" },
  });
  const [only, pricing, proposers] = await Promise.all([
    audienceNames(rows, db),
    getMarketPricing(db),
    db.user.findMany({ where: { id: { in: rows.flatMap((r) => r.addedByUserId ?? []) } }, select: { id: true, nameAsInId: true } }),
  ]);
  const proposer = new Map(proposers.map((p) => [p.id, p.nameAsInId]));
  return rows.map((r) => ({
    id: r.id, nameAr: r.nameAr, imageUrl: r.imageUrl, imageUrls: r.imageUrls, priceRiyal: r.priceRiyal, stock: r.stock,
    suggestedPoints: r.priceRiyal === null ? r.proposedPricePoints : pointsFor(r.priceRiyal, pricing),
    only: only(r), audience: r.targetStudentId ? "STUDENT" : r.audienceCircleId ? "CIRCLE" : "ALL",
    proposedByName: (r.addedByUserId && proposer.get(r.addedByUserId)) || null,
    createdAt: r.createdAt,
  }));
}

/** يبتّ في هديةٍ تنتظر مرّةً واحدة. */
async function decideGift(itemId: string, data: Prisma.MarketItemUpdateManyMutationInput, late: "marketApproveOnlyPending" | "marketRejectOnlyPending", db: PrismaClient) {
  if (!(await db.marketItem.count({ where: { id: itemId } }))) throw verr("marketItemNotFound");
  const { count } = await db.marketItem.updateMany({ where: { id: itemId, approvalStatus: MarketItemApproval.PENDING }, data });
  if (!count) throw verr(late);
  return db.marketItem.findUniqueOrThrow({ where: { id: itemId } });
}

/** الإدارة تقبل هدية الوليّ وتحدّد نقاطها ← APPROVED. وتصحّح سعرها بالريال إن شاءت. */
export async function approveGuardianGift(
  actorId: string,
  itemId: string,
  finalPricePoints: number,
  db: PrismaClient = prisma,
  priceRiyal?: number | null,
) {
  await assertMarketAdmin(actorId, db);
  if (!Number.isInteger(finalPricePoints) || finalPricePoints < 1) {
    throw verr("marketApprovedValuePositiveInt");
  }
  const riyal = priceRiyal === undefined ? {} : { priceRiyal: validRiyal(priceRiyal) };
  const item = await decideGift(itemId, { pricePoints: finalPricePoints, approvalStatus: MarketItemApproval.APPROVED, ...riyal }, "marketApproveOnlyPending", db);
  await emitEvent(db, {
    type: "GUARDIAN_GIFT_APPROVED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId,
    payload: { pricePoints: finalPricePoints },
  });
  return item;
}

/** الإدارة ترفض هدية الوليّ بسببٍ يراه ← REJECTED (لا تُعرَض ولا تُجنى). */
export async function rejectGuardianGift(
  actorId: string,
  itemId: string,
  reason: string,
  db: PrismaClient = prisma,
) {
  await assertMarketAdmin(actorId, db);
  const rejectReason = reason?.trim();
  if (!rejectReason) throw verr("rejectReasonRequiredMuddakir");
  const item = await decideGift(itemId, { approvalStatus: MarketItemApproval.REJECTED, rejectReason }, "marketRejectOnlyPending", db);
  await emitEvent(db, {
    type: "GUARDIAN_GIFT_REJECTED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId,
  });
  return item;
}

// ═══════════════ شراء الطالب المباشر (ج٢) ═══════════════

/** هل تاريخ الميلاد يقلّ عن ١٣ سنة عن الآن؟ (null → لا نفرض الموافقة). */
function isUnder13(birthDate: Date | null): boolean {
  if (!birthDate) return false;
  const now = new Date();
  const age13 = new Date(birthDate);
  age13.setFullYear(age13.getFullYear() + 13);
  return now < age13;
}

export interface SelfPurchaseResult {
  type: "purchase";
  purchaseId: string;
  itemName: string;
  pricePaid: number;
  balanceAfter: number;
}

export interface PurchaseRequestResult {
  type: "pending_guardian";
  requestId: string;
  itemName: string;
  pricePaid: number;
}

/**
 * الطالب يجني ثمرةً مباشرةً (بلا بائع/كود). القواعد نفسها: معتمَدة · مفعَّلة · في بيدره ·
 * مخزون متاح · رصيد يكفي — كلّه ذرّيّ. البائع = الطالب نفسه (sellerUserId = userId).
 * دون ١٣: ينشئ PurchaseRequest بانتظار موافقة وليّ الأمر (ج-١٢ج).
 */
export async function selfPurchase(
  studentUserId: string,
  marketItemId: string,
  db: PrismaClient = prisma,
): Promise<SelfPurchaseResult | PurchaseRequestResult> {
  const u = await db.user.findUnique({
    where: { id: studentUserId },
    select: { student: { select: { id: true } }, birthDate: true },
  });
  if (!u?.student) throw verr("marketNoStudentRecord");
  if (isUnder13(u.birthDate)) {
    return requestPurchaseGuardianConsent(studentUserId, u.student.id, marketItemId, db);
  }
  const studentId = u.student.id;

  return db.$transaction(async (tx) => {
    const item = await pickable(marketItemId, studentId, tx);

    const agg = await tx.pointTransaction.aggregate({
      where: { studentId },
      _sum: { amount: true },
    });
    const balance = agg._sum.amount ?? 0;
    if (balance < item.pricePoints) throw verr("marketInsufficientBalance");

    if (item.stock != null) {
      const dec = await tx.marketItem.updateMany({
        where: { id: item.id, stock: { gt: 0 } },
        data: { stock: { decrement: 1 } },
      });
      if (dec.count === 0) throw verr("marketStockOut");
    }

    await tx.pointItem.upsert({
      where: { id: MARKET_ITEM_ID },
      create: {
        id: MARKET_ITEM_ID,
        nameAr: MARKET_ITEM_NAME,
        value: -1,
        grantSource: PointGrantSource.AUTO,
        active: true,
      },
      update: {},
    });
    const txn = await tx.pointTransaction.create({
      data: {
        studentId,
        pointItemId: MARKET_ITEM_ID,
        amount: -item.pricePoints,
        grantSource: PointGrantSource.AUTO,
        grantedByUserId: studentUserId,
        note: `جَنْي: ${item.nameAr}`,
      },
    });

    const purchase = await tx.purchase.create({
      data: {
        studentId,
        marketItemId: item.id,
        pricePaid: item.pricePoints,
        sellerUserId: studentUserId,
        pointTransactionId: txn.id,
      },
    });

    await emitEvent(tx, {
      type: "MARKET_PURCHASE",
      subjectType: "Student",
      subjectId: studentId,
      actorId: studentUserId,
      payload: { marketItemId: item.id, pricePaid: item.pricePoints, purchaseId: purchase.id },
    });

    return {
      type: "purchase" as const,
      purchaseId: purchase.id,
      itemName: item.nameAr,
      pricePaid: item.pricePoints,
      balanceAfter: balance - item.pricePoints,
    };
  });
}

export interface StudentPurchase {
  id: string;
  itemName: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePaid: number;
  createdAt: Date;
  deliveredAt: Date | null;
}

/** مشتريات الطالب نفسه — للطالب وحده. مرتّبةٌ من الأحدث للأقدم. */
export async function listStudentPurchases(
  studentUserId: string,
  db: PrismaClient = prisma,
): Promise<StudentPurchase[]> {
  const u = await db.user.findUnique({ where: { id: studentUserId }, select: { student: { select: { id: true } } } });
  if (!u?.student) throw verr("marketNoStudentRecord");
  const studentId = u.student.id;

  const rows = await withoutRefunded(db, await db.purchase.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    select: { id: true, pricePaid: true, createdAt: true, deliveredAt: true, marketItemId: true },
  }));
  if (rows.length === 0) return [];

  const itemIds = [...new Set(rows.map((r) => r.marketItemId))];
  const items = await db.marketItem.findMany({
    where: { id: { in: itemIds } },
    select: { id: true, nameAr: true, imageUrl: true, imageUrls: true },
  });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return rows.map((r) => ({
    id: r.id,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
    imageUrls: itemMap.get(r.marketItemId)?.imageUrls ?? [],
    pricePaid: r.pricePaid,
    createdAt: r.createdAt,
    deliveredAt: r.deliveredAt,
  }));
}

export interface MarketItemDetail {
  id: string;
  nameAr: string;
  descriptionAr: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePoints: number;
  stock: number | null;
  active: boolean;
  category: string | null;
}

/** تفاصيل ثمرةٍ لمن هي في بيدره أو بيدر ابنه، أو معروضةٌ للجميع لمن يشاهد. */
export async function getMarketItemDetail(
  viewerUserId: string,
  itemId: string,
  db: PrismaClient = prisma,
): Promise<MarketItemDetail> {
  const [own, children] = await Promise.all([
    db.student.findUnique({ where: { userId: viewerUserId }, select: { id: true } }),
    db.guardianLink.findMany({ where: { guardianId: viewerUserId, status: GuardianLinkStatus.ACTIVE }, select: { studentId: true } }),
  ]);
  const mine = await Promise.all([...(own ? [own.id] : []), ...children.map((c) => c.studentId)].map((id) => baydarOf(id, db)));
  const item = await db.marketItem.findFirst({ where: { id: itemId, OR: own ? mine : [OPEN, ...mine] }, select: { ...ITEM_SELECT, active: true } });
  if (!item) throw verr("marketItemNotFound");
  const [{ id, nameAr, descriptionAr, imageUrl, imageUrls, pricePoints, stock, active, category }] = await withCategory([item], db);
  return { id, nameAr, descriptionAr, imageUrl, imageUrls, pricePoints, stock, active, category };
}

// ═══════════════ تصنيفات البيدر (ج-١٢ب) ═══════════════

export interface CategoryInput { nameAr: string; sortOrder?: number }
export interface CategoryItem { id: string; nameAr: string; sortOrder: number; active: boolean; createdAt: Date }

export async function listCategories(actorId: string, db: PrismaClient = prisma): Promise<CategoryItem[]> {
  await assertMarketAdmin(actorId, db);
  return db.marketItemCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}

/** القائمة العلنيّة للتصنيفات النشطة — للفلتر في صفحة الطالب/الولي. */
export async function listActiveCategories(db: PrismaClient = prisma): Promise<CategoryItem[]> {
  return db.marketItemCategory.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}

export async function createCategory(actorId: string, input: CategoryInput, db: PrismaClient = prisma): Promise<CategoryItem> {
  await assertMarketAdmin(actorId, db);
  const nameAr = input.nameAr?.trim();
  if (!nameAr) throw verr("marketCatNameRequired");
  const sortOrder = typeof input.sortOrder === "number" ? input.sortOrder : 0;
  const cat = await db.$transaction(async (tx) => {
    const created = await tx.marketItemCategory.create({ data: { nameAr, sortOrder } });
    await tx.auditLog.create({ data: { action: "CREATE", entity: "MarketItemCategory", entityId: created.id, actorId, label: nameAr } });
    return created;
  });
  return cat;
}

export async function updateCategory(actorId: string, catId: string, input: CategoryInput, db: PrismaClient = prisma): Promise<CategoryItem> {
  await assertMarketAdmin(actorId, db);
  const nameAr = input.nameAr?.trim();
  if (!nameAr) throw verr("marketCatNameRequired");
  const sortOrder = typeof input.sortOrder === "number" ? input.sortOrder : 0;
  const existing = await db.marketItemCategory.findUnique({ where: { id: catId }, select: { id: true } });
  if (!existing) throw verr("marketCatNotFound");
  const cat = await db.$transaction(async (tx) => {
    const updated = await tx.marketItemCategory.update({ where: { id: catId }, data: { nameAr, sortOrder } });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "MarketItemCategory", entityId: catId, actorId, label: nameAr } });
    return updated;
  });
  return cat;
}

export async function setCategoryActive(actorId: string, catId: string, active: boolean, db: PrismaClient = prisma): Promise<CategoryItem> {
  await assertMarketAdmin(actorId, db);
  const existing = await db.marketItemCategory.findUnique({ where: { id: catId }, select: { id: true, nameAr: true } });
  if (!existing) throw verr("marketCatNotFound");
  const cat = await db.$transaction(async (tx) => {
    const updated = await tx.marketItemCategory.update({ where: { id: catId }, data: { active } });
    await tx.auditLog.create({ data: { action: active ? "ENABLE" : "DISABLE", entity: "MarketItemCategory", entityId: catId, actorId, label: existing.nameAr } });
    return updated;
  });
  return cat;
}

// ═══════════════ إدارة الطلبات — للإدارة (ج-١٢ب) ═══════════════

export interface AdminPurchase {
  id: string;
  studentName: string;
  itemName: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePaid: number;
  createdAt: Date;
  deliveredAt: Date | null;
}

/** كلّ المشتريات — لشاشة الإدارة (مرتّبةٌ من الأحدث للأقدم). */
export async function listAllPurchasesForAdmin(actorId: string, db: PrismaClient = prisma): Promise<AdminPurchase[]> {
  await assertMarketAdmin(actorId, db);
  return loadPurchases({}, db);
}

/** ما ينتظر التسليم — لعدّاد الرئيسيّة؛ وهو المعروض «بانتظار التسليم» في صفحة الطلبات نفسها. */
export function listUndeliveredPurchases(db: PrismaClient = prisma): Promise<AdminPurchase[]> {
  return loadPurchases({ deliveredAt: null }, db);
}

/** غير المسلَّم أوّلاً، ثم الأحدث. */
async function loadPurchases(where: Prisma.PurchaseWhereInput, db: PrismaClient): Promise<AdminPurchase[]> {
  const rows = await withoutRefunded(db, await db.purchase.findMany({
    where,
    orderBy: [{ deliveredAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    select: { id: true, pricePaid: true, createdAt: true, deliveredAt: true, marketItemId: true, studentId: true },
  }));
  if (rows.length === 0) return [];

  const itemIds = [...new Set(rows.map((r) => r.marketItemId))];
  const studentIds = [...new Set(rows.map((r) => r.studentId))];

  const [items, students] = await Promise.all([
    db.marketItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameAr: true, imageUrl: true, imageUrls: true } }),
    db.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
  ]);
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const studentMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));

  return rows.map((r) => ({
    id: r.id,
    studentName: studentMap.get(r.studentId) ?? r.studentId,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
    imageUrls: itemMap.get(r.marketItemId)?.imageUrls ?? [],
    pricePaid: r.pricePaid,
    createdAt: r.createdAt,
    deliveredAt: r.deliveredAt,
  }));
}

/** يُسجّل تسليم طلب — للإدارة وحدها. */
export async function deliverPurchase(actorId: string, purchaseId: string, db: PrismaClient = prisma): Promise<void> {
  await assertMarketAdmin(actorId, db);
  const purchase = await db.purchase.findUnique({ where: { id: purchaseId }, select: { id: true, deliveredAt: true } });
  if (!purchase) throw verr("purchaseNotFound");
  if (purchase.deliveredAt) throw verr("purchaseAlreadyDelivered");
  await db.$transaction([
    db.purchase.update({ where: { id: purchaseId }, data: { deliveredAt: new Date() } }),
    db.auditLog.create({ data: { action: "DELIVER", entity: "Purchase", entityId: purchaseId, actorId, label: purchaseId } }),
  ]);
}

// ═══════════════ موافقة وليّ الأمر على الشراء (ج-١٢ج) ═══════════════
//
// دون ١٣: selfPurchase → requestPurchaseGuardianConsent (حجز النقاط) → ينتظر.
// وليّ الأمر: approve → شراء فعلي / reject → إعادة النقاط.
// الطالب: cancel → إعادة النقاط.

const MARKET_HOLD_ITEM_ID = "system-market-hold";
const MARKET_HOLD_ITEM_NAME = "حجز طلب بيدر";

/** يُنشئ طلب شراء بحجز النقاط — يُستدعى من selfPurchase إن كان دون ١٣. */
async function requestPurchaseGuardianConsent(
  studentUserId: string,
  studentId: string,
  marketItemId: string,
  db: PrismaClient,
): Promise<PurchaseRequestResult> {
  const item = await pickable(marketItemId, studentId, db);

  // هل هناك طلبٌ مفتوح لنفس البند؟ (حارس من التكرار)
  const existing = await db.purchaseRequest.findFirst({
    where: { studentId, marketItemId, status: PurchaseRequestStatus.PENDING_GUARDIAN },
    select: { id: true },
  });
  if (existing) throw verr("marketRequestAlreadyPending");

  const guardianLink = await db.guardianLink.findFirst({
    where: { studentId, status: GuardianLinkStatus.ACTIVE },
    select: { guardianId: true },
  });

  const result = await db.$transaction(async (tx) => {
    const agg = await tx.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } });
    const balance = agg._sum.amount ?? 0;
    if (balance < item.pricePoints) throw verr("marketInsufficientBalance");

    // حجز النقاط (خصمٌ مؤقّت)
    await tx.pointItem.upsert({
      where: { id: MARKET_HOLD_ITEM_ID },
      create: { id: MARKET_HOLD_ITEM_ID, nameAr: MARKET_HOLD_ITEM_NAME, value: -1, grantSource: PointGrantSource.AUTO, active: true },
      update: {},
    });
    const holdTxn = await tx.pointTransaction.create({
      data: { studentId, pointItemId: MARKET_HOLD_ITEM_ID, amount: -item.pricePoints, grantSource: PointGrantSource.AUTO, grantedByUserId: studentUserId, note: `حجز: ${item.nameAr}` },
    });

    const req = await tx.purchaseRequest.create({
      data: { studentId, marketItemId, pricePaid: item.pricePoints, guardianUserId: guardianLink?.guardianId ?? null, holdTxnId: holdTxn.id },
    });
    await tx.auditLog.create({ data: { action: "CREATE", entity: "PurchaseRequest", entityId: req.id, actorId: studentUserId, label: item.nameAr } });
    return { requestId: req.id, itemName: item.nameAr, pricePaid: item.pricePoints };
  });

  await emitEvent(db, { type: "MARKET_REQUEST_CREATED", subjectType: "Student", subjectId: studentId, actorId: studentUserId, payload: { marketItemId, pricePaid: item.pricePoints } });
  return { type: "pending_guardian" as const, ...result };
}

export interface GuardianPendingRequest {
  id: string;
  studentName: string;
  itemName: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePaid: number;
  requestedAt: Date;
}

/** طلبات الشراء المعلّقة لأبناء وليّ الأمر — للعرض في صفحته. */
export async function listPendingRequestsForGuardian(
  guardianUserId: string,
  db: PrismaClient = prisma,
): Promise<GuardianPendingRequest[]> {
  const rows = await db.purchaseRequest.findMany({
    where: { guardianUserId, status: PurchaseRequestStatus.PENDING_GUARDIAN },
    orderBy: { requestedAt: "desc" },
  });
  if (rows.length === 0) return [];

  const studentIds = [...new Set(rows.map((r) => r.studentId))];
  const itemIds = [...new Set(rows.map((r) => r.marketItemId))];
  const [students, items] = await Promise.all([
    db.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.marketItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameAr: true, imageUrl: true, imageUrls: true } }),
  ]);
  const stuMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return rows.map((r) => ({
    id: r.id,
    studentName: stuMap.get(r.studentId) ?? r.studentId,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
    imageUrls: itemMap.get(r.marketItemId)?.imageUrls ?? [],
    pricePaid: r.pricePaid,
    requestedAt: r.requestedAt,
  }));
}

export interface StudentPendingRequest {
  id: string;
  itemName: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePaid: number;
  requestedAt: Date;
  status: PurchaseRequestStatus;
}

/** طلبات الشراء للطالب نفسه (كل الحالات) — للعرض في صفحته. */
export async function listStudentPurchaseRequests(
  studentUserId: string,
  db: PrismaClient = prisma,
): Promise<StudentPendingRequest[]> {
  const u = await db.user.findUnique({ where: { id: studentUserId }, select: { student: { select: { id: true } } } });
  if (!u?.student) throw verr("marketNoStudentRecord");
  const rows = await db.purchaseRequest.findMany({
    where: { studentId: u.student.id },
    orderBy: { requestedAt: "desc" },
  });
  if (rows.length === 0) return [];

  const itemIds = [...new Set(rows.map((r) => r.marketItemId))];
  const items = await db.marketItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameAr: true, imageUrl: true, imageUrls: true } });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return rows.map((r) => ({
    id: r.id,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
    imageUrls: itemMap.get(r.marketItemId)?.imageUrls ?? [],
    pricePaid: r.pricePaid,
    requestedAt: r.requestedAt,
    status: r.status,
  }));
}

/** وليّ الأمر يوافق على طلب الشراء → ينشئ Purchase والحجز يصبح نهائيًّا. */
export async function approvePurchaseRequest(
  guardianUserId: string,
  requestId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  const { studentId, marketItemId } = await db.$transaction(async (tx) => {
    const req = await tx.purchaseRequest.findUnique({ where: { id: requestId } });
    if (!req) throw verr("purchaseRequestNotFound");
    if (req.guardianUserId !== guardianUserId) throw aerr("marketNoCodeRequestForStudent");

    const item = await tx.marketItem.findUnique({ where: { id: req.marketItemId } });
    if (!item || item.deletedAt) throw verr("marketItemNotFound");
    if (!item.active) throw verr("marketItemDisabled");

    if (item.stock != null) {
      const dec = await tx.marketItem.updateMany({ where: { id: item.id, stock: { gt: 0 } }, data: { stock: { decrement: 1 } } });
      if (dec.count === 0) throw verr("marketStockOut");
    }
    const purchase = await tx.purchase.create({
      data: { studentId: req.studentId, marketItemId: req.marketItemId, pricePaid: req.pricePaid, sellerUserId: guardianUserId, pointTransactionId: req.holdTxnId },
    });
    // الحارس الذرّيّ — يصفر إن عولج سابقاً (ضغط مزدوج / طلبان متزامنان)
    const claimed = await tx.purchaseRequest.updateMany({
      where: { id: requestId, status: PurchaseRequestStatus.PENDING_GUARDIAN },
      data: { status: PurchaseRequestStatus.APPROVED, purchaseId: purchase.id, resolvedAt: new Date() },
    });
    if (claimed.count === 0) throw verr("purchaseRequestNotPending");
    await tx.auditLog.create({ data: { action: "APPROVE", entity: "PurchaseRequest", entityId: requestId, actorId: guardianUserId, label: item.nameAr } });
    return { studentId: req.studentId, marketItemId: req.marketItemId };
  });

  await emitEvent(db, { type: "MARKET_REQUEST_APPROVED", subjectType: "Student", subjectId: studentId, actorId: guardianUserId, payload: { requestId, marketItemId } });
}

/** وليّ الأمر يرفض طلب الشراء → تُعاد النقاط. */
export async function rejectPurchaseRequest(
  guardianUserId: string,
  requestId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  const { studentId } = await db.$transaction(async (tx) => {
    const req = await tx.purchaseRequest.findUnique({ where: { id: requestId } });
    if (!req) throw verr("purchaseRequestNotFound");
    if (req.guardianUserId !== guardianUserId) throw aerr("marketNoCodeRequestForStudent");

    if (req.holdTxnId) {
      await tx.pointTransaction.create({
        data: { studentId: req.studentId, pointItemId: MARKET_HOLD_ITEM_ID, amount: req.pricePaid, grantSource: PointGrantSource.AUTO, grantedByUserId: guardianUserId, note: `إعادة حجز (رفض): ${req.marketItemId}` },
      });
    }
    const claimed = await tx.purchaseRequest.updateMany({
      where: { id: requestId, status: PurchaseRequestStatus.PENDING_GUARDIAN },
      data: { status: PurchaseRequestStatus.REJECTED, resolvedAt: new Date() },
    });
    if (claimed.count === 0) throw verr("purchaseRequestNotPending");
    await tx.auditLog.create({ data: { action: "REJECT", entity: "PurchaseRequest", entityId: requestId, actorId: guardianUserId, label: req.marketItemId } });
    return { studentId: req.studentId };
  });

  await emitEvent(db, { type: "MARKET_REQUEST_REJECTED", subjectType: "Student", subjectId: studentId, actorId: guardianUserId, payload: { requestId } });
}

/** الطالب نفسه (أو وليّه) يلغي طلب الشراء → تُعاد النقاط. */
export async function cancelPurchaseRequest(
  callerUserId: string,
  requestId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const req = await tx.purchaseRequest.findUnique({ where: { id: requestId } });
    if (!req) throw verr("purchaseRequestNotFound");
    const u = await tx.user.findUnique({ where: { id: callerUserId }, select: { student: { select: { id: true } } } });
    const isOwner = u?.student?.id === req.studentId;
    const isGuardian = req.guardianUserId === callerUserId;
    if (!isOwner && !isGuardian) throw aerr("marketNoCodeRequestForStudent");

    if (req.holdTxnId) {
      await tx.pointTransaction.create({
        data: { studentId: req.studentId, pointItemId: MARKET_HOLD_ITEM_ID, amount: req.pricePaid, grantSource: PointGrantSource.AUTO, grantedByUserId: callerUserId, note: `إعادة حجز (إلغاء): ${req.marketItemId}` },
      });
    }
    const claimed = await tx.purchaseRequest.updateMany({
      where: { id: requestId, status: PurchaseRequestStatus.PENDING_GUARDIAN },
      data: { status: PurchaseRequestStatus.CANCELLED, resolvedAt: new Date() },
    });
    if (claimed.count === 0) throw verr("purchaseRequestNotPending");
    await tx.auditLog.create({ data: { action: "CANCEL", entity: "PurchaseRequest", entityId: requestId, actorId: callerUserId, label: req.marketItemId } });
  });
}

/** رفع صورة بيدر — يعيد URL العامّ من Supabase Storage (bucket market-items). */
export async function uploadMarketImage(buffer: Buffer, contentType: string): Promise<string> {
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("storage not configured (SUPABASE_SERVICE_ROLE_KEY/URL missing).");
  const { randomBytes } = await import("node:crypto");
  const name = `${randomBytes(16).toString("hex")}.${ext}`;
  const res = await fetch(`${base}/storage/v1/object/market-items/${name}`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": contentType, "x-upsert": "false" },
    body: new Uint8Array(buffer),
  });
  if (!res.ok) throw new Error(`market image upload failed: ${res.status}`);
  return `${base}/storage/v1/object/public/market-items/${name}`;
}
