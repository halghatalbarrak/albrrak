import { enrolledIn } from "./admin-modes";
import { randomBytes } from "node:crypto";

import {
  ConsentDecision,
  EventScope,
  GuardianLinkStatus,
  MarketItemApproval,
  MarketItemType,
  Prisma,
  PointGrantSource,
  Role,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { type AuthProvider, defaultAuthProvider } from "./auth-provider";

import { emailVariants, phoneVariants } from "@/lib/phone";
import { ensureLogin } from "./login-account";
import { emitEvent } from "./events";
import { refundTrip } from "./trip-refund";
import { verr, aerr } from "./errors";

// ═══════════════ نظام الأحداث (الرحلات) ═══════════════

/** targetCircleIds = [] يعني كل الحلقات النشطة. */
async function resolveCircleIds(targetCircleIds: string[], db: PrismaClient): Promise<string[]> {
  if (targetCircleIds.length > 0) return targetCircleIds;
  const circles = await db.circle.findMany({ where: { deletedAt: null }, select: { id: true } });
  return circles.map((c) => c.id);
}
//
// الحدث = MarketItem بـitemType=EVENT. تفاصيله في EventMeta.
// الموافقة (EventConsent) تُنشئ Purchase بسعر الحدث (٠=مجانيّ).
// قواعد مطلقة:
//   • الإنشاء والنشر: الإدارة (SUPER_ADMIN/CIRCLE_MANAGER).
//   • الموافقة: وليّ الأمر (GUARDIAN) قبل الموعد النهائيّ وبعد النشر.
//   • رابط الدعوة: خاصٌّ بوليّ الأمر، صالحٌ حتى يوم الحدث.
//   • أحداث MUDDAKIR: يوافق الحافظ نفسه (13+)، لا وليٌّ.

const ADMIN_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

function isAdmin(roles: Role[]): boolean {
  return roles.some((r) => ADMIN_ROLES.includes(r));
}

async function assertAdmin(actorId: string, db: PrismaClient): Promise<Role[]> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!isAdmin(actor.roles)) throw aerr("tripEventAdminOnly");
  return actor.roles;
}

// ═══════════════ إنشاء الحدث (الإدارة) ═══════════════

export interface ProgramItem {
  time: string;
  icon: string;
  titleAr: string;
}

export interface CreateEventInput {
  nameAr: string;
  pricePoints: number;
  scope?: EventScope;
  place: string;
  departureAt: Date;
  returnAt?: Date | null;
  meetingPoint?: string | null;
  whatToBring?: string | null;
  supervisorNames?: string[];
  capacity?: number | null;
  consentDeadline: Date;
  consentText?: string;
  program?: ProgramItem[] | null;
  targetCircleIds?: string[];
  targetPrograms?: string[];
}

/** ينشئ حدثًا جديدًا (MarketItem+EventMeta) ويعيد معرّفيهما. */
export async function createEvent(
  actorId: string,
  input: CreateEventInput,
  db: PrismaClient = prisma,
): Promise<{ marketItemId: string; eventMetaId: string }> {
  await assertAdmin(actorId, db);

  const nameAr = input.nameAr?.trim();
  if (!nameAr) throw verr("tripEventPlaceRequired"); // يُعاد استعمال مفتاحٍ قريب — الاسم ضمني
  if (!input.place?.trim()) throw verr("tripEventPlaceRequired");
  if (!input.departureAt) throw verr("tripEventDepartureRequired");
  if (!input.consentDeadline) throw verr("tripEventDeadlineRequired");
  if (input.consentDeadline >= input.departureAt) throw verr("tripEventDeadlineAfterDeparture");
  if (!Number.isInteger(input.pricePoints) || input.pricePoints < 0) throw verr("marketValuePositiveInt");

  return db.$transaction(async (tx) => {
    const item = await tx.marketItem.create({
      data: {
        nameAr,
        pricePoints: input.pricePoints,
        itemType: MarketItemType.EVENT,
        approvalStatus: MarketItemApproval.APPROVED,
        active: false, // غير نشطٌ حتى النشر
      },
    });
    const meta = await tx.eventMeta.create({
      data: {
        marketItemId: item.id,
        scope: input.scope ?? EventScope.CIRCLES,
        place: input.place.trim(),
        departureAt: input.departureAt,
        returnAt: input.returnAt ?? null,
        meetingPoint: input.meetingPoint?.trim() ?? null,
        whatToBring: input.whatToBring?.trim() ?? null,
        supervisorNames: input.supervisorNames ?? [],
        capacity: input.capacity ?? null,
        consentDeadline: input.consentDeadline,
        requiresConsent: true,
        consentText: input.consentText ?? "",
        program: (input.program ?? []) as unknown as Prisma.InputJsonValue,
        targetCircleIds: input.targetCircleIds ?? [],
        targetPrograms: input.targetPrograms ?? [],
        createdByUserId: actorId,
      },
    });
    await emitEvent(tx, {
      type: "TRIP_EVENT_CREATED",
      subjectType: "EventMeta",
      subjectId: meta.id,
      actorId,
      payload: { nameAr, departureAt: input.departureAt, scope: meta.scope },
    });
    return { marketItemId: item.id, eventMetaId: meta.id };
  });
}

/** ينشر الحدث (يُفعّل MarketItem ويضبط publishedAt). */
export async function publishEvent(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({ where: { id: eventMetaId }, select: { id: true, marketItemId: true, publishedAt: true } });
  if (!meta) throw verr("tripEventNotFound");
  const now = new Date();
  await db.$transaction([
    db.marketItem.update({ where: { id: meta.marketItemId }, data: { active: true } }),
    db.eventMeta.update({ where: { id: eventMetaId }, data: { publishedAt: now } }),
  ]);
  await emitEvent(db, { type: "TRIP_EVENT_PUBLISHED", subjectType: "EventMeta", subjectId: eventMetaId, actorId });
}

// ═══════════════ قائمة الأحداث ═══════════════

export interface EventSummary {
  eventMetaId: string;
  marketItemId: string;
  nameAr: string;
  pricePoints: number;
  scope: EventScope;
  place: string;
  departureAt: Date;
  returnAt: Date | null;
  meetingPoint: string | null;
  whatToBring: string | null;
  supervisorNames: string[];
  consentDeadline: Date;
  publishedAt: Date | null;
  capacity: number | null;
  consentCount: number;
  approvedCount: number;
  targetCircleIds: string[];
  consentText: string;
  program: ProgramItem[];
}

/** كلّ الأحداث للإدارة (منشورة وغير منشورة). */
export async function listEventsAdmin(actorId: string, db: PrismaClient = prisma): Promise<EventSummary[]> {
  await assertAdmin(actorId, db);
  return _listEvents(db, {});
}

/** الأحداث المنشورة لوليّ الأمر (أو حافظ مدّكر). */
export async function listEventsPublished(db: PrismaClient = prisma): Promise<EventSummary[]> {
  return _listEvents(db, { publishedOnly: true });
}

async function _listEvents(db: PrismaClient, opts: { publishedOnly?: boolean }): Promise<EventSummary[]> {
  const metas = await db.eventMeta.findMany({
    where: opts.publishedOnly ? { publishedAt: { not: null } } : {},
    orderBy: { departureAt: "asc" },
    select: {
      id: true, marketItemId: true, scope: true, place: true, departureAt: true,
      returnAt: true, meetingPoint: true, whatToBring: true, supervisorNames: true,
      consentDeadline: true, publishedAt: true, capacity: true, targetCircleIds: true, consentText: true,
      program: true,
    },
  });
  if (!metas.length) return [];

  const itemIds = metas.map((m) => m.marketItemId);
  const items = await db.marketItem.findMany({
    where: { id: { in: itemIds } },
    select: { id: true, nameAr: true, pricePoints: true },
  });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  const counts = await db.eventConsent.groupBy({
    by: ["eventMetaId"],
    _count: { id: true },
  });
  const approvedCounts = await db.eventConsent.groupBy({
    by: ["eventMetaId"],
    where: { decision: ConsentDecision.APPROVED },
    _count: { id: true },
  });
  const countMap = new Map(counts.map((c) => [c.eventMetaId, c._count.id]));
  const approvedMap = new Map(approvedCounts.map((c) => [c.eventMetaId, c._count.id]));

  return metas.map((m) => {
    const item = itemMap.get(m.marketItemId);
    return {
      eventMetaId: m.id,
      marketItemId: m.marketItemId,
      nameAr: item?.nameAr ?? "",
      pricePoints: item?.pricePoints ?? 0,
      scope: m.scope,
      place: m.place,
      departureAt: m.departureAt,
      returnAt: m.returnAt,
      meetingPoint: m.meetingPoint ?? null,
      whatToBring: m.whatToBring ?? null,
      supervisorNames: m.supervisorNames ?? [],
      consentDeadline: m.consentDeadline,
      publishedAt: m.publishedAt,
      capacity: m.capacity,
      consentCount: countMap.get(m.id) ?? 0,
      approvedCount: approvedMap.get(m.id) ?? 0,
      targetCircleIds: m.targetCircleIds,
      consentText: m.consentText,
      program: Array.isArray(m.program) ? (m.program as unknown as ProgramItem[]) : [],
    };
  });
}

/** يُحدِّث الحلقات المستهدفة لحدثٍ قائم. */
export async function updateEventCircles(
  actorId: string,
  eventMetaId: string,
  targetCircleIds: string[],
  db: PrismaClient = prisma,
): Promise<void> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({ where: { id: eventMetaId }, select: { id: true } });
  if (!meta) throw verr("tripEventNotFound");
  await db.eventMeta.update({ where: { id: eventMetaId }, data: { targetCircleIds } });
  await emitEvent(db, { type: "TRIP_EVENT_CIRCLES_UPDATED", subjectType: "EventMeta", subjectId: eventMetaId, actorId, payload: { count: targetCircleIds.length } });
}

export interface UpdateEventInput {
  nameAr?: string;
  place?: string;
  departureAt?: Date;
  returnAt?: Date | null;
  meetingPoint?: string | null;
  whatToBring?: string | null;
  supervisorNames?: string[];
  consentDeadline?: Date;
  pricePoints?: number;
  capacity?: number | null;
  scope?: EventScope;
  targetCircleIds?: string[];
  consentText?: string;
  program?: ProgramItem[] | null;
}

/** يُحدِّث حقول حدثٍ قائم (MarketItem.nameAr/pricePoints + EventMeta). */
export async function updateEvent(
  actorId: string,
  eventMetaId: string,
  input: UpdateEventInput,
  db: PrismaClient = prisma,
): Promise<void> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { id: true, marketItemId: true },
  });
  if (!meta) throw verr("tripEventNotFound");
  await db.$transaction(async (tx) => {
    if (input.nameAr !== undefined || input.pricePoints !== undefined) {
      await tx.marketItem.update({
        where: { id: meta.marketItemId },
        data: {
          ...(input.nameAr !== undefined ? { nameAr: input.nameAr.trim() } : {}),
          ...(input.pricePoints !== undefined ? { pricePoints: input.pricePoints } : {}),
        },
      });
    }
    await tx.eventMeta.update({
      where: { id: eventMetaId },
      data: {
        ...(input.place !== undefined ? { place: input.place.trim() } : {}),
        ...(input.departureAt !== undefined ? { departureAt: input.departureAt } : {}),
        ...(input.returnAt !== undefined ? { returnAt: input.returnAt } : {}),
        ...(input.meetingPoint !== undefined ? { meetingPoint: input.meetingPoint?.trim() ?? null } : {}),
        ...(input.whatToBring !== undefined ? { whatToBring: input.whatToBring?.trim() ?? null } : {}),
        ...(input.supervisorNames !== undefined ? { supervisorNames: input.supervisorNames } : {}),
        ...(input.consentDeadline !== undefined ? { consentDeadline: input.consentDeadline } : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
        ...(input.targetCircleIds !== undefined ? { targetCircleIds: input.targetCircleIds } : {}),
        ...(input.consentText !== undefined ? { consentText: input.consentText } : {}),
        ...(input.program !== undefined ? { program: (input.program ?? []) as unknown as Prisma.InputJsonValue } : {}),
      },
    });
  });
  await emitEvent(db, { type: "TRIP_EVENT_UPDATED", subjectType: "EventMeta", subjectId: eventMetaId, actorId });
}

// ═══════════════ موافقة وليّ الأمر ═══════════════

export interface SubmitConsentInput {
  eventMetaId: string;
  studentId: string;
  decision: "APPROVED" | "REJECTED";
  emergencyPhone: string;
  notes?: string | null;
  acceptedTerms: boolean;
  ip?: string;
}

export interface ConsentResult {
  consentId: string;
  purchaseId: string | null;
  /** نقاطٌ أُعيدت لتحوّل الموافقة إلى رفض — ٠ إن لم يكن. */
  refundedPoints: number;
}

/**
 * يسجّل موافقة وليّ الأمر (أو رفضه) على حدثٍ لأحد أبنائه.
 * موافقةٌ مدفوعة تحوّلت إلى رفض ⟵ تعود نقاطها كاملةً بحركةٍ جديدة (وبعد آخر موعدٍ لا يتغيّر القرار أصلاً).
 * إذا APPROVED ومجانيّ ⟵ Purchase فوريّة. إذا مدفوع ⟵ تُنشأ حركةٌ سالبة + Purchase.
 */
export async function submitConsent(
  guardianUserId: string,
  input: SubmitConsentInput,
  db: PrismaClient = prisma,
): Promise<ConsentResult> {
  // ١) ولاية على الطالب؟
  const link = await db.guardianLink.findFirst({
    where: { guardianId: guardianUserId, studentId: input.studentId, status: GuardianLinkStatus.ACTIVE },
    select: { id: true },
  });
  if (!link) throw aerr("tripEventNotGuardianOfStudent");

  // ٢) الحدث موجودٌ ومنشور وفي موعده؟
  const meta = await db.eventMeta.findUnique({
    where: { id: input.eventMetaId },
    select: { id: true, marketItemId: true, publishedAt: true, consentDeadline: true, capacity: true, requiresConsent: true, consentText: true },
  });
  if (!meta) throw verr("tripEventNotFound");
  if (!meta.publishedAt) throw verr("tripEventNotPublished");
  const now = new Date();
  if (now > meta.consentDeadline) throw verr("tripEventDeadlinePassed");

  // ٣) الطاقة الاستيعابيّة (عند APPROVED)؟
  if (input.decision === "APPROVED" && meta.capacity != null) {
    const approvedSoFar = await db.eventConsent.count({
      where: { eventMetaId: input.eventMetaId, decision: ConsentDecision.APPROVED },
    });
    if (approvedSoFar >= meta.capacity) throw verr("tripEventCapacityFull");
  }

  // ٤) الشروط مقبولة عند الموافقة؟ (نصّها اختياريّ في الإنشاء: بلا نصٍّ لا شيء يُقبل)
  if (input.decision === "APPROVED") {
    if (!input.emergencyPhone?.trim()) throw verr("tripEventEmergencyPhoneRequired");
    if (meta.consentText.trim() && !input.acceptedTerms) throw verr("tripEventTermsRequired");
  }

  const item = await db.marketItem.findUnique({
    where: { id: meta.marketItemId },
    select: { pricePoints: true },
  });
  const price = item?.pricePoints ?? 0;

  return db.$transaction(async (tx) => {
    // قرارا الابن نفسه في الرحلة نفسها يتتابعان ولا يتداخلان: فلا خصمَ ولا إعادةَ مرّتين
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${input.eventMetaId}:${input.studentId}`}))`;
    // upsert الموافقة (تعديلٌ إن سبق وقدّم، إنشاءٌ إن لا)
    const existing = await tx.eventConsent.findUnique({
      where: { eventMetaId_studentId: { eventMetaId: input.eventMetaId, studentId: input.studentId } },
      select: { id: true, purchaseId: true, decision: true },
    });

    let consentId: string;
    let purchaseId = existing?.purchaseId ?? null;
    const decisionVal = input.decision === "APPROVED" ? ConsentDecision.APPROVED : ConsentDecision.REJECTED;

    if (existing) {
      await tx.eventConsent.update({
        where: { id: existing.id },
        data: {
          decision: decisionVal,
          emergencyPhone: input.emergencyPhone?.trim() ?? "",
          notes: input.notes?.trim() ?? null,
          acceptedTerms: input.acceptedTerms,
          ip: input.ip ?? null,
        },
      });
      consentId = existing.id;
    } else {
      const consent = await tx.eventConsent.create({
        data: {
          eventMetaId: input.eventMetaId,
          studentId: input.studentId,
          guardianUserId,
          decision: decisionVal,
          emergencyPhone: input.emergencyPhone?.trim() ?? "",
          notes: input.notes?.trim() ?? null,
          acceptedTerms: input.acceptedTerms,
          ip: input.ip ?? null,
        },
      });
      consentId = consent.id;
    }

    // سجلّ تاريخيّ
    await tx.consentHistory.create({
      data: { consentId, decision: decisionVal, ip: input.ip ?? null },
    });

    // من الموافقة إلى الرفض: تعود النقاط، ويُفكّ الشراء عن القرار، فإن وافق ثانيةً خُصمت مرّةً واحدة.
    // (من كان مرفوضاً قبل هذا الحكم لا يُمسّ: لا تحوّلَ من موافقةٍ فيه.)
    let refundedPoints = 0;
    if (input.decision === "REJECTED" && existing?.decision === ConsentDecision.APPROVED && purchaseId) {
      refundedPoints = await refundTrip(tx, purchaseId, guardianUserId);
      if (refundedPoints > 0) {
        purchaseId = null;
        await tx.eventConsent.update({ where: { id: consentId }, data: { purchaseId } });
      }
    }

    // شراءٌ عند الموافقة (مجانيّ أو مدفوع)، مرّةً واحدة: تكرار الموافقة لا يخصم ثانيةً
    if (input.decision === "APPROVED" && !purchaseId) {
      if (price > 0) {
        // خصمٌ من الرصيد
        const MARKET_ITEM_ID = "system-market-purchase";
        await tx.pointItem.upsert({
          where: { id: MARKET_ITEM_ID },
          create: { id: MARKET_ITEM_ID, nameAr: "جَنْي من البيدر", value: -1, grantSource: PointGrantSource.AUTO, active: true },
          update: {},
        });
        const txn = await tx.pointTransaction.create({
          data: {
            studentId: input.studentId,
            pointItemId: MARKET_ITEM_ID,
            amount: -price,
            grantSource: PointGrantSource.AUTO,
            grantedByUserId: guardianUserId,
            note: `تسجيل في حدث`,
          },
        });
        const purchase = await tx.purchase.create({
          data: {
            studentId: input.studentId,
            marketItemId: meta.marketItemId,
            pricePaid: price,
            sellerUserId: guardianUserId,
            pointTransactionId: txn.id,
          },
        });
        purchaseId = purchase.id;
        await tx.eventConsent.update({ where: { id: consentId }, data: { purchaseId } });
      } else {
        const purchase = await tx.purchase.create({
          data: {
            studentId: input.studentId,
            marketItemId: meta.marketItemId,
            pricePaid: 0,
            sellerUserId: guardianUserId,
          },
        });
        purchaseId = purchase.id;
        await tx.eventConsent.update({ where: { id: consentId }, data: { purchaseId } });
      }
    }

    await emitEvent(tx, {
      type: input.decision === "APPROVED" ? "TRIP_CONSENT_APPROVED" : "TRIP_CONSENT_REJECTED",
      subjectType: "EventConsent",
      subjectId: consentId,
      actorId: guardianUserId,
      payload: { eventMetaId: input.eventMetaId, studentId: input.studentId, ...(refundedPoints && { refundedPoints }) },
    });

    await tx.auditLog.create({
      data: {
        action: "CONSENT_SUBMIT",
        entity: "EventConsent",
        entityId: consentId,
        actorId: guardianUserId,
        label: `${input.decision} — طالب`,
      },
    });

    return { consentId, purchaseId, refundedPoints };
  });
}

// ═══════════════ رابط الدعوة ═══════════════

/** يولّد (أو يُجدّد) رابط دعوةٍ لوليّ الأمر لحدثٍ بعينه. */
export async function generateInvite(
  actorId: string,
  guardianUserId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<{ token: string; validUntil: Date }> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { id: true, departureAt: true },
  });
  if (!meta) throw verr("tripEventNotFound");

  const token = randomBytes(32).toString("hex");
  const validUntil = meta.departureAt; // صالحٌ حتى يوم الحدث

  await db.guardianInvite.create({
    data: { token, guardianUserId, eventMetaId, validUntil },
  });
  return { token, validUntil };
}

/** يتحقّق من صلاحيّة رابط الدعوة ويعيد guardianUserId وeventMetaId. */
export async function resolveInvite(
  token: string,
  db: PrismaClient = prisma,
): Promise<{ guardianUserId: string; eventMetaId: string }> {
  const invite = await db.guardianInvite.findUnique({
    where: { token },
    select: { guardianUserId: true, eventMetaId: true, validUntil: true },
  });
  if (!invite) throw verr("tripEventInviteInvalid");
  if (new Date() > invite.validUntil) throw verr("tripEventInviteExpired");

  // تسجيل الزيارة (بلا تعطيل الرابط)
  await db.guardianInvite.update({ where: { token }, data: { visitedAt: new Date() } });
  return { guardianUserId: invite.guardianUserId, eventMetaId: invite.eventMetaId };
}

// ═══════════════ لوحة الإدارة ═══════════════

export interface ConsentRow {
  consentId: string;
  studentId: string;
  guardianUserId: string;
  decision: ConsentDecision;
  emergencyPhone: string;
  notes: string | null;
  createdAt: Date;
}

/** قائمة الموافقات لحدثٍ (للإدارة: جدول الحالة). */
export async function listConsentsForEvent(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<ConsentRow[]> {
  await assertAdmin(actorId, db);
  const rows = await db.eventConsent.findMany({
    where: { eventMetaId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, studentId: true, guardianUserId: true, decision: true,
      emergencyPhone: true, notes: true, createdAt: true,
    },
  });
  return rows.map((r) => ({
    consentId: r.id,
    studentId: r.studentId,
    guardianUserId: r.guardianUserId,
    decision: r.decision,
    emergencyPhone: r.emergencyPhone,
    notes: r.notes,
    createdAt: r.createdAt,
  }));
}

// ═══════════════ لوحة الدعوات ═══════════════

export interface InviteGuardianRow {
  guardianUserId: string;
  guardianName: string;
  guardianPhone: string | null;
  children: Array<{ studentId: string; name: string; consentDecision: "APPROVED" | "REJECTED" | null }>;
  invite: { token: string; sentAt: Date | null; visitedAt: Date | null } | null;
}

/** فعاليّةٌ لحلقاتٍ بعينها لطلاب الحلقات وحدهم، والعامّة (بلا حلقاتٍ محدّدة) كما هي. */
const invited = (targets: string[]): Prisma.EnrollmentWhereInput => (targets.length ? enrolledIn("circles") : { endedAt: null });

/** جميع أولياء أمور طلاب الحلقات المستهدفة مع حالة دعوتهم. */
export async function listGuardiansForEvent(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<InviteGuardianRow[]> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { targetCircleIds: true },
  });
  if (!meta) throw verr("tripEventNotFound");
  const circleIds0 = await resolveCircleIds(meta.targetCircleIds, db);

  const enrollments = await db.enrollment.findMany({
    where: { ...invited(meta.targetCircleIds), circleId: { in: circleIds0 } },
    select: { studentId: true },
  });
  const studentIds = [...new Set(enrollments.map((e) => e.studentId))];
  if (!studentIds.length) return [];

  const links = await db.guardianLink.findMany({
    where: { studentId: { in: studentIds }, status: GuardianLinkStatus.ACTIVE },
    select: { guardianId: true, studentId: true },
  });
  const guardianIds = [...new Set(links.map((l) => l.guardianId))];
  if (!guardianIds.length) return [];

  const [guardianUsers, students, invites, consents] = await Promise.all([
    db.user.findMany({
      where: { id: { in: guardianIds } },
      select: { id: true, nameAsInId: true, phone: true },
    }),
    db.student.findMany({
      where: { id: { in: studentIds } },
      select: { id: true, user: { select: { nameAsInId: true } } },
    }),
    db.guardianInvite.findMany({
      where: { eventMetaId, guardianUserId: { in: guardianIds } },
      orderBy: { createdAt: "desc" },
      select: { guardianUserId: true, token: true, sentAt: true, visitedAt: true },
    }),
    db.eventConsent.findMany({
      where: { eventMetaId, studentId: { in: studentIds } },
      select: { studentId: true, decision: true },
    }),
  ]);

  const guardianMap = new Map(guardianUsers.map((u) => [u.id, u]));
  const studentMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  // آخر دعوة لكل وليّ
  const inviteMap = new Map<string, { token: string; sentAt: Date | null; visitedAt: Date | null }>();
  for (const inv of invites) {
    if (!inviteMap.has(inv.guardianUserId)) inviteMap.set(inv.guardianUserId, inv);
  }
  const consentMap = new Map(consents.map((c) => [c.studentId, c.decision as "APPROVED" | "REJECTED"]));

  const guardianToStudents = new Map<string, string[]>();
  for (const link of links) {
    const list = guardianToStudents.get(link.guardianId) ?? [];
    if (!list.includes(link.studentId)) list.push(link.studentId);
    guardianToStudents.set(link.guardianId, list);
  }

  return guardianIds.map((gId) => {
    const gUser = guardianMap.get(gId);
    const childIds = guardianToStudents.get(gId) ?? [];
    return {
      guardianUserId: gId,
      guardianName: gUser?.nameAsInId ?? "—",
      guardianPhone: gUser?.phone ?? null,
      children: childIds.map((sId) => ({
        studentId: sId,
        name: studentMap.get(sId) ?? "—",
        consentDecision: consentMap.get(sId) ?? null,
      })),
      invite: inviteMap.get(gId) ?? null,
    };
  });
}

/** يُرجع الدعوة القائمة (غير المنتهية) أو ينشئ واحدة جديدة. */
export async function getOrCreateInvite(
  actorId: string,
  guardianUserId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<{ token: string; validUntil: Date }> {
  await assertAdmin(actorId, db);
  const existing = await db.guardianInvite.findFirst({
    where: { guardianUserId, eventMetaId, validUntil: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { token: true, validUntil: true },
  });
  if (existing) return existing;

  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { departureAt: true },
  });
  if (!meta) throw verr("tripEventNotFound");
  const token = randomBytes(32).toString("hex");
  const validUntil = meta.departureAt;
  await db.guardianInvite.create({ data: { token, guardianUserId, eventMetaId, validUntil } });
  return { token, validUntil };
}

/** يُسجّل وقت إرسال الدعوة. */
export async function markInviteSent(
  actorId: string,
  token: string,
  db: PrismaClient = prisma,
): Promise<void> {
  await assertAdmin(actorId, db);
  await db.guardianInvite.update({ where: { token }, data: { sentAt: new Date() } });
}

export interface BusListResult {
  event: {
    nameAr: string;
    place: string;
    departureAt: Date;
    meetingPoint: string | null;
    supervisorNames: string[];
    program: ProgramItem[];
  };
  students: { studentId: string; emergencyPhone: string; notes: string | null }[];
}

/** «قائمة الحافلة»: الموافقون فقط مع أرقام الطوارئ وبرنامج الحدث — للطباعة. */
export async function busList(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<BusListResult> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { place: true, departureAt: true, meetingPoint: true, supervisorNames: true, program: true, marketItemId: true },
  });
  if (!meta) throw verr("tripEventNotFound");
  const item = await db.marketItem.findUnique({ where: { id: meta.marketItemId }, select: { nameAr: true } });
  const rows = await db.eventConsent.findMany({
    where: { eventMetaId, decision: ConsentDecision.APPROVED },
    orderBy: { createdAt: "asc" },
    select: { studentId: true, emergencyPhone: true, notes: true },
  });
  return {
    event: {
      nameAr: item?.nameAr ?? "",
      place: meta.place,
      departureAt: meta.departureAt,
      meetingPoint: meta.meetingPoint,
      supervisorNames: meta.supervisorNames,
      program: Array.isArray(meta.program) ? (meta.program as unknown as ProgramItem[]) : [],
    },
    students: rows,
  };
}

/** ملخّص الحالة لحدثٍ: موافق/رافض/لم يردّ — للوحة الإدارة. */
export interface EventStats {
  total: number;
  approved: number;
  rejected: number;
  noResponse: number;
}

export async function eventStats(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<EventStats> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { targetCircleIds: true, capacity: true },
  });
  if (!meta) throw verr("tripEventNotFound");

  const [approved, rejected] = await Promise.all([
    db.eventConsent.count({ where: { eventMetaId, decision: ConsentDecision.APPROVED } }),
    db.eventConsent.count({ where: { eventMetaId, decision: ConsentDecision.REJECTED } }),
  ]);
  const total = meta.capacity ?? approved + rejected;
  return { total, approved, rejected, noResponse: Math.max(0, total - approved - rejected) };
}

// ═══════════════ نظام الدعوة بالجوال (أولياء الأمور بلا حساب) ═══════════════

export interface PhoneInviteRow {
  kind: "phone";
  phone: string;
  students: Array<{ studentId: string; name: string; consentDecision: "APPROVED" | "REJECTED" | null }>;
  invite: { token: string; sentAt: Date | null; visitCount: number; resolvedUserId: string | null } | null;
}
export interface AccountInviteRow {
  kind: "account";
  guardianUserId: string;
  guardianName: string;
  guardianPhone: string | null;
  children: Array<{ studentId: string; name: string; consentDecision: "APPROVED" | "REJECTED" | null }>;
  invite: { token: string; sentAt: Date | null; visitedAt: Date | null } | null;
}
export interface NoPhoneRow {
  kind: "nophone";
  students: Array<{ studentId: string; name: string }>;
}
export type InviteRowV2 = PhoneInviteRow | AccountInviteRow | NoPhoneRow;

/** لوحة الدعوات الموحّدة: حسابات موجودة + جوال بلا حساب + بلا جوال. */
export async function listGuardiansForEventV2(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<InviteRowV2[]> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { targetCircleIds: true, departureAt: true },
  });
  if (!meta) throw verr("tripEventNotFound");
  const circleIds1 = await resolveCircleIds(meta.targetCircleIds, db);

  const enrollments = await db.enrollment.findMany({
    where: { ...invited(meta.targetCircleIds), circleId: { in: circleIds1 } },
    select: { studentId: true },
  });
  const studentIds = [...new Set(enrollments.map((e) => e.studentId))];
  if (!studentIds.length) return [];

  const [students, links, consents] = await Promise.all([
    db.student.findMany({
      where: { id: { in: studentIds } },
      select: { id: true, user: { select: { nameAsInId: true } } },
    }),
    db.guardianLink.findMany({
      where: { studentId: { in: studentIds }, status: GuardianLinkStatus.ACTIVE },
      select: { guardianId: true, studentId: true },
    }),
    db.eventConsent.findMany({
      where: { eventMetaId, studentId: { in: studentIds } },
      select: { studentId: true, decision: true },
    }),
  ]);

  const studentMap = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  const consentMap = new Map(consents.map((c) => [c.studentId, c.decision as "APPROVED" | "REJECTED"]));
  const linkedStudentIds = new Set(links.map((l) => l.studentId));

  // ── المجموعة أ: حسابات موجودة (GuardianLink) ──
  const guardianIds = [...new Set(links.map((l) => l.guardianId))];
  const result: InviteRowV2[] = [];

  if (guardianIds.length) {
    const [guardianUsers, oldInvites] = await Promise.all([
      db.user.findMany({
        where: { id: { in: guardianIds } },
        select: { id: true, nameAsInId: true, phone: true },
      }),
      db.guardianInvite.findMany({
        where: { eventMetaId, guardianUserId: { in: guardianIds } },
        orderBy: { createdAt: "desc" },
        select: { guardianUserId: true, token: true, sentAt: true, visitedAt: true },
      }),
    ]);
    const guardianMap = new Map(guardianUsers.map((u) => [u.id, u]));
    const inviteMap = new Map<string, { token: string; sentAt: Date | null; visitedAt: Date | null }>();
    for (const inv of oldInvites) {
      if (!inviteMap.has(inv.guardianUserId)) inviteMap.set(inv.guardianUserId, inv);
    }
    const guardianToStudents = new Map<string, string[]>();
    for (const link of links) {
      const list = guardianToStudents.get(link.guardianId) ?? [];
      if (!list.includes(link.studentId)) list.push(link.studentId);
      guardianToStudents.set(link.guardianId, list);
    }
    for (const gId of guardianIds) {
      const gUser = guardianMap.get(gId);
      const childIds = guardianToStudents.get(gId) ?? [];
      result.push({
        kind: "account",
        guardianUserId: gId,
        guardianName: gUser?.nameAsInId ?? "—",
        guardianPhone: gUser?.phone ?? null,
        children: childIds.map((sId) => ({
          studentId: sId,
          name: studentMap.get(sId) ?? "—",
          consentDecision: consentMap.get(sId) ?? null,
        })),
        invite: inviteMap.get(gId) ?? null,
      });
    }
  }

  // ── المجموعة ب: جوال بلا حساب ──
  const unlinkedIds = studentIds.filter((id) => !linkedStudentIds.has(id));
  if (unlinkedIds.length) {
    const apps = await db.application.findMany({
      where: { studentId: { in: unlinkedIds } },
      select: { studentId: true, guardianPhone: true },
    });
    const phoneToStudents = new Map<string, string[]>();
    for (const app of apps) {
      if (!app.studentId) continue;
      const phone = app.guardianPhone?.trim();
      if (!phone) continue;
      const list = phoneToStudents.get(phone) ?? [];
      if (!list.includes(app.studentId)) list.push(app.studentId);
      phoneToStudents.set(phone, list);
    }
    const studentsWithPhone = new Set(apps.map((a) => a.studentId).filter(Boolean));
    const studentsNoPhone = unlinkedIds.filter((id) => !studentsWithPhone.has(id));

    if (phoneToStudents.size) {
      const phoneInvites = await db.phoneInvite.findMany({
        where: { eventMetaId },
        orderBy: { createdAt: "desc" },
        select: { token: true, studentIds: true, sentAt: true, visitCount: true, resolvedUserId: true },
      });
      for (const [phone, sIds] of phoneToStudents.entries()) {
        const matchingInvite = phoneInvites.find((pi) =>
          pi.studentIds.some((sid) => sIds.includes(sid)),
        ) ?? null;
        result.push({
          kind: "phone",
          phone,
          students: sIds.map((sId) => ({
            studentId: sId,
            name: studentMap.get(sId) ?? "—",
            consentDecision: consentMap.get(sId) ?? null,
          })),
          invite: matchingInvite
            ? { token: matchingInvite.token, sentAt: matchingInvite.sentAt, visitCount: matchingInvite.visitCount, resolvedUserId: matchingInvite.resolvedUserId }
            : null,
        });
      }
    }

    if (studentsNoPhone.length) {
      result.push({
        kind: "nophone",
        students: studentsNoPhone.map((sId) => ({ studentId: sId, name: studentMap.get(sId) ?? "—" })),
      });
    }
  }

  return result;
}

/** ينشئ (أو يُرجع القائم) رابط دعوة بالجوال لمجموعة طلاب في حدثٍ. */
export async function getOrCreatePhoneInvite(
  actorId: string,
  phone: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<{ token: string; validUntil: Date }> {
  await assertAdmin(actorId, db);
  const meta = await db.eventMeta.findUnique({
    where: { id: eventMetaId },
    select: { id: true, departureAt: true, targetCircleIds: true },
  });
  if (!meta) throw verr("tripEventNotFound");

  const phone_ = phone.trim();
  if (!phone_) throw verr("tripEventPlaceRequired");

  // جمع معرّفات الطلاب الملتحقين بالحلقات المستهدفة والذين جوال وليّهم = phone_
  const apps = await db.application.findMany({
    where: { guardianPhone: phone_, studentId: { not: null } },
    select: { studentId: true },
  });
  const candidateIds = apps.map((a) => a.studentId as string);
  if (!candidateIds.length) throw verr("tripEventNotFound");

  const circleIds2 = await resolveCircleIds(meta.targetCircleIds, db);
  const enrolled = await db.enrollment.findMany({
    where: { studentId: { in: candidateIds }, ...invited(meta.targetCircleIds), circleId: { in: circleIds2 } },
    select: { studentId: true },
  });
  const studentIds = [...new Set(enrolled.map((e) => e.studentId))];
  if (!studentIds.length) throw verr("tripEventNotFound");

  // هل هناك رابط قائم لنفس مجموعة الطلاب وهذا الحدث؟
  const existing = await db.phoneInvite.findFirst({
    where: { eventMetaId, validUntil: { gt: new Date() }, studentIds: { hasEvery: studentIds } },
    orderBy: { createdAt: "desc" },
    select: { token: true, validUntil: true },
  });
  if (existing) return existing;

  const token = randomBytes(32).toString("hex");
  const validUntil = meta.departureAt;
  await db.phoneInvite.create({ data: { token, studentIds, eventMetaId, validUntil } });
  return { token, validUntil };
}

/** يُسجّل وقت إرسال الدعوة بالجوال. */
export async function markPhoneInviteSent(
  actorId: string,
  token: string,
  db: PrismaClient = prisma,
): Promise<void> {
  await assertAdmin(actorId, db);
  await db.phoneInvite.update({ where: { token }, data: { sentAt: new Date() } });
}

const PHONE_INVITE_MAX_VISITS = 10;

/** يُنشئ حساب وليّ الأمر (إن لم يكن موجودًا)، يُضيف دور GUARDIAN، يُنشئ GuardianLinks، ويولّد رابط دخولٍ سحريًّا. */
export async function resolvePhoneInvite(
  token: string,
  appOrigin: string,
  db: PrismaClient = prisma,
  auth: AuthProvider = defaultAuthProvider,
): Promise<{ actionLink: string }> {
  const invite = await db.phoneInvite.findUnique({
    where: { token },
    select: { id: true, studentIds: true, eventMetaId: true, validUntil: true, visitCount: true },
  });
  if (!invite) throw verr("tripEventInviteInvalid");
  if (new Date() > invite.validUntil) throw verr("tripEventInviteExpired");
  if (invite.visitCount >= PHONE_INVITE_MAX_VISITS) throw verr("tripEventInviteExpired");

  // استرداد الجوال من الطلبات (أوّل طالب كافٍ — جميعهم نفس الجوال)
  const app = await db.application.findFirst({
    where: { studentId: { in: invite.studentIds } },
    select: { guardianPhone: true },
  });
  if (!app?.guardianPhone) throw verr("tripEventInviteInvalid");
  const phone = app.guardianPhone.trim();

  // البريد المشتقّ من الجوال (للمصادقة فقط — لا يُستخدم للتواصل)
  const sanitized = phone.replace(/\D/g, "");
  const derivedEmail = `p${sanitized}@phoneauth.albrrak.local`;

  // ١) ابحث عن مستخدم DB بالجوال أو البريد المشتقّ
  // هويّة الدخول أوّلاً، ثمّ وليّ أمرٍ بالجوال نفسه. ولا يُؤخذ الابن الذي يحمل رقم وليّه.
  const select = { id: true, roles: true, authId: true, email: true } as const;
  let dbUser =
    (await db.user.findFirst({ where: { email: { in: [derivedEmail, ...emailVariants(phone)] } }, select })) ??
    (await db.user.findFirst({ where: { deletedAt: null, phone: { in: phoneVariants(phone) }, student: null }, select }));

  if (!dbUser) {
    // ٢) أنشئ مستخدمًا في Supabase
    const { authId } = await auth.createAuthUser({ email: derivedEmail, phone });
    // ٣) أنشئ مستخدمًا في DB
    dbUser = await db.user.create({
      data: {
        authId,
        email: derivedEmail,
        phone,
        nameAsInId: "وليّ أمر",
        gender: "MALE",
        roles: [Role.GUARDIAN],
      },
      select,
    });
    await db.auditLog.create({
      data: {
        action: "PHONE_INVITE_ACCOUNT_CREATED",
        entity: "PhoneInvite",
        entityId: invite.id,
        actorId: dbUser.id,
        label: "حساب وليّ أمر مُنشَأ عبر رابط الجوال",
      },
    });
  } else if (!(dbUser.roles as string[]).includes("GUARDIAN")) {
    // أضف GUARDIAN إن لم يكن موجودًا
    await db.user.update({
      where: { id: dbUser.id },
      data: { roles: { push: Role.GUARDIAN } },
    });
    await db.auditLog.create({
      data: {
        action: "PHONE_INVITE_ROLE_ADDED",
        entity: "PhoneInvite",
        entityId: invite.id,
        actorId: dbUser.id,
        label: "دور GUARDIAN أُضيف عبر رابط الجوال",
      },
    });
  }

  // ٤) أنشئ GuardianLinks (upsert — آمنٌ عند التكرار)
  for (const studentId of invite.studentIds) {
    const existing = await db.guardianLink.findFirst({
      where: { guardianId: dbUser.id, studentId, status: GuardianLinkStatus.ACTIVE },
      select: { id: true },
    });
    if (!existing) {
      await db.guardianLink.create({
        data: { guardianId: dbUser.id, studentId, status: GuardianLinkStatus.ACTIVE },
      });
    }
  }

  // ٥) زيادة visitCount وتسجيل resolvedUserId
  await db.phoneInvite.update({
    where: { id: invite.id },
    data: { visitCount: { increment: 1 }, resolvedUserId: dbUser.id },
  });

  // ٦) توليد رابط الدخول السحريّ
  const redirectTo = `${appOrigin}/guardian/events?eventMetaId=${invite.eventMetaId}`;
  // لحسابه هو: وليٌّ مسجّلٌ من قبل بريده غير المشتقّ أعلاه، وقد لا يكون له حساب دخولٍ بعد.
  const email = dbUser.authId && dbUser.email ? dbUser.email : await ensureLogin(dbUser.id, db, auth);
  const { actionLink } = await auth.generateMagicLink({ email, redirectTo });
  return { actionLink };
}
