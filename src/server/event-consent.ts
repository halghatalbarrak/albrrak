import { randomBytes } from "node:crypto";

import {
  ConsentDecision,
  EventScope,
  GuardianLinkStatus,
  MarketItemApproval,
  MarketItemType,
  PointGrantSource,
  Role,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";

import { emitEvent } from "./events";
import { verr, aerr } from "./errors";

// ═══════════════ نظام الأحداث (الرحلات) ═══════════════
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
  consentDeadline: Date;
  publishedAt: Date | null;
  capacity: number | null;
  consentCount: number;
  approvedCount: number;
}

/** كلّ الأحداث للإدارة (منشورة وغير منشورة). */
export async function listEventsAdmin(actorId: string, db: PrismaClient = prisma): Promise<EventSummary[]> {
  await assertAdmin(actorId, db);
  return _listEvents(db, {});
}

/** الأحداث المنشورة لوليّ الأمر (أو حافظ المدّكر). */
export async function listEventsPublished(db: PrismaClient = prisma): Promise<EventSummary[]> {
  return _listEvents(db, { publishedOnly: true });
}

async function _listEvents(db: PrismaClient, opts: { publishedOnly?: boolean }): Promise<EventSummary[]> {
  const metas = await db.eventMeta.findMany({
    where: opts.publishedOnly ? { publishedAt: { not: null } } : {},
    orderBy: { departureAt: "asc" },
    select: {
      id: true, marketItemId: true, scope: true, place: true, departureAt: true,
      returnAt: true, consentDeadline: true, publishedAt: true, capacity: true,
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
      consentDeadline: m.consentDeadline,
      publishedAt: m.publishedAt,
      capacity: m.capacity,
      consentCount: countMap.get(m.id) ?? 0,
      approvedCount: approvedMap.get(m.id) ?? 0,
    };
  });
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
}

/**
 * يسجّل موافقة وليّ الأمر (أو رفضه) على حدثٍ لأحد أبنائه.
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
    select: { id: true, marketItemId: true, publishedAt: true, consentDeadline: true, capacity: true, requiresConsent: true },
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

  // ٤) الشروط مقبولة عند الموافقة؟
  if (input.decision === "APPROVED") {
    if (!input.emergencyPhone?.trim()) throw verr("tripEventEmergencyPhoneRequired");
    if (!input.acceptedTerms) throw verr("tripEventTermsRequired");
  }

  const item = await db.marketItem.findUnique({
    where: { id: meta.marketItemId },
    select: { pricePoints: true },
  });
  const price = item?.pricePoints ?? 0;

  return db.$transaction(async (tx) => {
    // upsert الموافقة (تعديلٌ إن سبق وقدّم، إنشاءٌ إن لا)
    const existing = await tx.eventConsent.findUnique({
      where: { eventMetaId_studentId: { eventMetaId: input.eventMetaId, studentId: input.studentId } },
      select: { id: true },
    });

    let consentId: string;
    let purchaseId: string | null = null;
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

    // شراءٌ عند الموافقة (مجانيّ أو مدفوع)
    if (input.decision === "APPROVED") {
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
      payload: { eventMetaId: input.eventMetaId, studentId: input.studentId },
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

    return { consentId, purchaseId };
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
    orderBy: { createdAt: "asc" },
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
  if (!meta.targetCircleIds.length) return [];

  const enrollments = await db.enrollment.findMany({
    where: { endedAt: null, circleId: { in: meta.targetCircleIds } },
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

/** «قائمة الحافلة»: الموافقون فقط مع أرقام الطوارئ — للطباعة. */
export async function busList(
  actorId: string,
  eventMetaId: string,
  db: PrismaClient = prisma,
): Promise<{ studentId: string; emergencyPhone: string; notes: string | null }[]> {
  await assertAdmin(actorId, db);
  const rows = await db.eventConsent.findMany({
    where: { eventMetaId, decision: ConsentDecision.APPROVED },
    orderBy: { createdAt: "asc" },
    select: { studentId: true, emergencyPhone: true, notes: true },
  });
  return rows;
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
