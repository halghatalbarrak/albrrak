import { randomInt } from "node:crypto";

import {
  GuardianLinkStatus,
  MarketItemApproval,
  MarketScope,
  PointGrantSource,
  ProgramKey,
  PurchaseRequestStatus,
  Role,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";
import { muddakirProgramId } from "./muddakir-profile";

import { prisma } from "@/lib/prisma";

import { getBalance } from "./economy";
import { emitEvent } from "./events";
import { withoutRefunded } from "./trip-refund";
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
async function assertMarketAdmin(actorId: string, db: PrismaClient): Promise<Role[]> {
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
  return { nameAr, pricePoints: input.pricePoints, imageUrl, stock, descriptionAr, sortOrder, imageUrls, categoryId, scope };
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

/** كلّ السلع (المفعّلة أوّلًا) — لشاشة الإدارة. */
export async function listMarketItems(actorId: string, db: PrismaClient = prisma) {
  await assertMarketAdmin(actorId, db);
  return db.marketItem.findMany({
    where: { deletedAt: null },
    orderBy: [{ active: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });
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
}

/**
 * الثمرات العامّة المتاحة للجَنْي (مفعّلة · معتمَدة · عامّة · المخزون غير نافد) — للبائع
 * قبل تحديد الطالب. لا تشمل ثمرة الوليّ المعلّقة (PENDING) ولا الموجَّهة لطالبٍ بعينه.
 */
export async function listSellableItems(
  actorId: string,
  db: PrismaClient = prisma,
): Promise<SellableItem[]> {
  await assertSeller(actorId, db);
  const items = await db.marketItem.findMany({
    where: { active: true, deletedAt: null, approvalStatus: MarketItemApproval.APPROVED, targetStudentId: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, nameAr: true, descriptionAr: true, imageUrl: true, imageUrls: true, pricePoints: true, stock: true, categoryId: true },
  });
  // نُخفي النافد (stock=0) من الشبكة؛ والخادم يرفضه أيضًا في الجَنْي (حارسٌ مزدوج).
  return items.filter((i) => i.stock == null || i.stock > 0);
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
 * النطاقات المرئيّة لطالبٍ بعينه: ALL دائمًا + CIRCLES إن كان في حلقات + MUDDAKIR إن كان حافظًا.
 */
async function getStudentVisibleScopes(studentId: string, db: PrismaClient): Promise<MarketScope[]> {
  const scopes: MarketScope[] = [MarketScope.ALL];
  // هل هو حافظٌ في المدّكر؟
  try {
    const mId = await muddakirProgramId(db);
    const mEnroll = await db.enrollment.findFirst({
      where: { studentId, programId: mId, endedAt: null },
      select: { id: true },
    });
    if (mEnroll) scopes.push(MarketScope.MUDDAKIR);
  } catch { /* برنامج غير مبذور */ }
  // هل هو في برنامج حلقات (غير المدّكر)؟
  const cEnroll = await db.enrollment.findFirst({
    where: {
      studentId,
      endedAt: null,
      program: { key: { not: ProgramKey.MUDDAKIR } },
    },
    select: { id: true },
  });
  if (cEnroll) scopes.push(MarketScope.CIRCLES);
  return scopes;
}

/**
 * محرّك عرض البيدر لطالب: مفعّلة · معتمَدة · (عامّة أو موجَّهة له) · في نطاقه · المخزون غير نافد.
 * لا يُرجِع addedByUserId إطلاقًا (خصوصيّة المصدر عن الطالب — ECONOMY_RULES الركن ٢-ب).
 * categoryId: تصفيةٌ اختياريّة بالتصنيف.
 */
async function bidderItems(studentId: string, db: PrismaClient, categoryId?: string | null): Promise<SellableItem[]> {
  const scopes = await getStudentVisibleScopes(studentId, db);
  const items = await db.marketItem.findMany({
    where: {
      active: true,
      deletedAt: null,
      approvalStatus: MarketItemApproval.APPROVED,
      OR: [{ targetStudentId: null }, { targetStudentId: studentId }],
      scope: { in: scopes },
      ...(categoryId ? { categoryId } : {}),
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, nameAr: true, descriptionAr: true, imageUrl: true, imageUrls: true, pricePoints: true, stock: true, categoryId: true },
  });
  return items.filter((i) => i.stock == null || i.stock > 0);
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
async function resolveCodeTarget(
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
    const item = await tx.marketItem.findUnique({ where: { id: args.marketItemId } });
    if (!item) throw verr("marketItemNotFound");
    if (!item.active) throw verr("marketItemDisabled");
    // م٦ب-٢: لا تُجنى ثمرةٌ غير معتمَدة (PENDING/REJECTED)، ولا ثمرةٌ موجَّهةٌ لطالبٍ آخر.
    if (item.approvalStatus !== MarketItemApproval.APPROVED) {
      throw verr("marketItemNotApproved");
    }
    if (item.targetStudentId != null && item.targetStudentId !== codeRow.studentId) {
      throw verr("marketItemNotInStudentBaydar");
    }
    if (item.stock != null && item.stock <= 0) throw verr("marketStockOut");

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
  return links
    .map((l) => ({ studentId: l.student.id, name: l.student.user.nameAsInId }))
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
  proposedPricePoints: number;
  imageUrl?: string | null;
  /** طالبٌ بعينه (خاصّة به) أو null/غياب (عامّة لكلّ البيدر). */
  targetStudentId?: string | null;
}

/**
 * وليّ الأمر يضيف ثمرةً (جائزة): تبدأ PENDING بقيمةٍ مقترحة، addedBy=الوليّ. الموجَّهة
 * تحتاج ولايةً نشطةً على الطالب (وإلّا رُفضت). القيمة المثبّتة تُساوي المقترحة حتى يعتمدها
 * المدير أو يعدّلها. المخزون الافتراضيّ ١ (جائزةٌ واحدةٌ يُحضِرها الوليّ).
 */
export async function addGuardianGift(
  guardianUserId: string,
  input: GuardianGiftInput,
  db: PrismaClient = prisma,
) {
  await assertGuardian(guardianUserId, db);

  const nameAr = input.nameAr?.trim();
  if (!nameAr) throw verr("marketItemNameRequired");
  if (!Number.isInteger(input.proposedPricePoints) || input.proposedPricePoints < 1) {
    throw verr("marketProposedValuePositiveInt");
  }
  const imageUrl = input.imageUrl?.trim() || null;

  let targetStudentId: string | null = null;
  if (input.targetStudentId) {
    // ثمرةٌ موجَّهة ⟵ لا بدّ من ولايةٍ نشطةٍ على هذا الطالب (رفضُ «لغير ابنه»).
    const link = await db.guardianLink.findFirst({
      where: { guardianId: guardianUserId, studentId: input.targetStudentId, status: GuardianLinkStatus.ACTIVE },
      select: { id: true },
    });
    if (!link) throw aerr("marketNoAddForStudent");
    targetStudentId = input.targetStudentId;
  }

  const item = await db.marketItem.create({
    data: {
      nameAr,
      imageUrl,
      pricePoints: input.proposedPricePoints, // القيمة المثبّتة = المقترحة حتى يعتمدها المدير
      proposedPricePoints: input.proposedPricePoints,
      stock: 1, // جائزةٌ واحدةٌ يُحضِرها الوليّ (الإدارة تعدّلها إن شاءت)
      addedByUserId: guardianUserId,
      targetStudentId,
      approvalStatus: MarketItemApproval.PENDING,
    },
  });
  await emitEvent(db, {
    type: "GUARDIAN_GIFT_PROPOSED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId: guardianUserId,
    payload: { proposedPricePoints: input.proposedPricePoints, targetStudentId },
  });
  return item;
}

/**
 * بيدر طالبٍ لعرضه للطالب نفسه أو وليّه (نافذةٌ لا جَنْي): الثمرات المعتمَدة المتاحة له.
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
  const target = await resolveCodeTarget(viewerUserId, studentId, db); // الطالب نفسه أو وليٌّ نشط
  return bidderItems(target, db, categoryId);
}

export interface PendingGift {
  id: string;
  nameAr: string;
  imageUrl: string | null;
  proposedPricePoints: number | null;
  targetStudentId: string | null;
  targetStudentName: string | null; // null = عامّة
  proposedByName: string | null;    // للإدارة فقط — لا يظهر للطالب أبدًا
  createdAt: Date;
}

/** ثمرات الوليّ المعلّقة (PENDING) — لشاشة الإدارة، مع مقترِحها والطالب المستهدف. */
export async function listPendingGuardianGifts(
  actorId: string,
  db: PrismaClient = prisma,
): Promise<PendingGift[]> {
  await assertMarketAdmin(actorId, db);
  const rows = await db.marketItem.findMany({
    where: { approvalStatus: MarketItemApproval.PENDING },
    orderBy: { createdAt: "desc" },
  });

  // أسماء المقترِحين والطلاب المستهدَفين (بلا FK — استعلامٌ واحدٌ لكلٍّ).
  const proposerIds = [...new Set(rows.map((r) => r.addedByUserId).filter((x): x is string => !!x))];
  const targetIds = [...new Set(rows.map((r) => r.targetStudentId).filter((x): x is string => !!x))];
  const [proposers, targets] = await Promise.all([
    proposerIds.length
      ? db.user.findMany({ where: { id: { in: proposerIds } }, select: { id: true, nameAsInId: true } })
      : Promise.resolve([]),
    targetIds.length
      ? db.student.findMany({ where: { id: { in: targetIds } }, select: { id: true, user: { select: { nameAsInId: true } } } })
      : Promise.resolve([]),
  ]);
  const proposerName = new Map(proposers.map((p) => [p.id, p.nameAsInId]));
  const targetName = new Map(targets.map((t) => [t.id, t.user.nameAsInId]));

  return rows.map((r) => ({
    id: r.id,
    nameAr: r.nameAr,
    imageUrl: r.imageUrl,
    proposedPricePoints: r.proposedPricePoints,
    targetStudentId: r.targetStudentId,
    targetStudentName: r.targetStudentId ? targetName.get(r.targetStudentId) ?? null : null,
    proposedByName: r.addedByUserId ? proposerName.get(r.addedByUserId) ?? null : null,
    createdAt: r.createdAt,
  }));
}

/** الإدارة تعتمد ثمرة الوليّ: تثبّت القيمة النهائيّة (من المقترحة أو معدَّلة) ← APPROVED. */
export async function approveGuardianGift(
  actorId: string,
  itemId: string,
  finalPricePoints: number,
  db: PrismaClient = prisma,
) {
  await assertMarketAdmin(actorId, db);
  if (!Number.isInteger(finalPricePoints) || finalPricePoints < 1) {
    throw verr("marketApprovedValuePositiveInt");
  }
  const existing = await db.marketItem.findUnique({
    where: { id: itemId },
    select: { id: true, approvalStatus: true },
  });
  if (!existing) throw verr("marketItemNotFound");
  if (existing.approvalStatus !== MarketItemApproval.PENDING) {
    throw verr("marketApproveOnlyPending");
  }
  const item = await db.marketItem.update({
    where: { id: itemId },
    data: { pricePoints: finalPricePoints, approvalStatus: MarketItemApproval.APPROVED },
  });
  await emitEvent(db, {
    type: "GUARDIAN_GIFT_APPROVED",
    subjectType: "MarketItem",
    subjectId: item.id,
    actorId,
    payload: { pricePoints: finalPricePoints },
  });
  return item;
}

/** الإدارة ترفض ثمرة الوليّ ← REJECTED (لا تُعرَض ولا تُجنى). */
export async function rejectGuardianGift(
  actorId: string,
  itemId: string,
  db: PrismaClient = prisma,
) {
  await assertMarketAdmin(actorId, db);
  const existing = await db.marketItem.findUnique({
    where: { id: itemId },
    select: { id: true, approvalStatus: true },
  });
  if (!existing) throw verr("marketItemNotFound");
  if (existing.approvalStatus !== MarketItemApproval.PENDING) {
    throw verr("marketRejectOnlyPending");
  }
  const item = await db.marketItem.update({
    where: { id: itemId },
    data: { approvalStatus: MarketItemApproval.REJECTED },
  });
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
    const item = await tx.marketItem.findUnique({ where: { id: marketItemId } });
    if (!item) throw verr("marketItemNotFound");
    if (!item.active) throw verr("marketItemDisabled");
    if (item.approvalStatus !== MarketItemApproval.APPROVED) throw verr("marketItemNotApproved");
    if (item.targetStudentId != null && item.targetStudentId !== studentId) {
      throw verr("marketItemNotInStudentBaydar");
    }
    if (item.stock != null && item.stock <= 0) throw verr("marketStockOut");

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
    select: { id: true, nameAr: true, imageUrl: true },
  });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return rows.map((r) => ({
    id: r.id,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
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
}

/** تفاصيل ثمرة للطالب — معتمَدة ومفعَّلة فقط. */
export async function getMarketItemDetail(
  itemId: string,
  db: PrismaClient = prisma,
): Promise<MarketItemDetail> {
  const item = await db.marketItem.findUnique({
    where: { id: itemId },
    select: { id: true, nameAr: true, descriptionAr: true, imageUrl: true, imageUrls: true, pricePoints: true, stock: true, active: true, approvalStatus: true },
  });
  if (!item || item.approvalStatus !== MarketItemApproval.APPROVED || !item.active) {
    throw verr("marketItemNotFound");
  }
  return { id: item.id, nameAr: item.nameAr, descriptionAr: item.descriptionAr, imageUrl: item.imageUrl, imageUrls: item.imageUrls, pricePoints: item.pricePoints, stock: item.stock, active: item.active };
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
    db.marketItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameAr: true, imageUrl: true } }),
    db.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
  ]);
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const studentMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));

  return rows.map((r) => ({
    id: r.id,
    studentName: studentMap.get(r.studentId) ?? r.studentId,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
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
  const item = await db.marketItem.findUnique({ where: { id: marketItemId } });
  if (!item) throw verr("marketItemNotFound");
  if (!item.active) throw verr("marketItemDisabled");
  if (item.approvalStatus !== MarketItemApproval.APPROVED) throw verr("marketItemNotApproved");
  if (item.targetStudentId != null && item.targetStudentId !== studentId) throw verr("marketItemNotInStudentBaydar");
  if (item.stock != null && item.stock <= 0) throw verr("marketStockOut");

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
    db.marketItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameAr: true, imageUrl: true } }),
  ]);
  const stuMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return rows.map((r) => ({
    id: r.id,
    studentName: stuMap.get(r.studentId) ?? r.studentId,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
    pricePaid: r.pricePaid,
    requestedAt: r.requestedAt,
  }));
}

export interface StudentPendingRequest {
  id: string;
  itemName: string;
  imageUrl: string | null;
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
  const items = await db.marketItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameAr: true, imageUrl: true } });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return rows.map((r) => ({
    id: r.id,
    itemName: itemMap.get(r.marketItemId)?.nameAr ?? r.marketItemId,
    imageUrl: itemMap.get(r.marketItemId)?.imageUrl ?? null,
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
    if (!item) throw verr("marketItemNotFound");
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
