import { ConsentDecision, EventScope, GuardianLinkStatus, MarketItemType, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  createEvent,
  publishEvent,
  submitConsent,
  listConsentsForEvent,
  busList,
  eventStats,
  generateInvite,
  resolveInvite,
} from "../event-consent";
import { AuthorizationError, ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createUser, createStudent } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// ── مساعدات ──

async function makeAdmin() {
  return createUser(prisma, { roles: [Role.SUPER_ADMIN] });
}

async function makeGuardian() {
  return createUser(prisma, { roles: [Role.GUARDIAN] });
}

async function makeStudentWithGuardian() {
  const { student } = await createStudent(prisma);
  const guardian = await makeGuardian();
  await prisma.guardianLink.create({
    data: { guardianId: guardian.id, studentId: student.id, status: GuardianLinkStatus.ACTIVE },
  });
  return { student, guardian };
}

async function makeEvent(adminId: string, overrides: Partial<Parameters<typeof createEvent>[1]> = {}) {
  const now = new Date();
  const departure = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // بعد أسبوع
  const deadline = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);  // بعد ٥ أيّام
  return createEvent(adminId, {
    nameAr: "رحلة الخيف",
    place: "مسجد الخيف",
    departureAt: departure,
    consentDeadline: deadline,
    pricePoints: 0,
    ...overrides,
  }, prisma);
}

// ═══════════════ إنشاء الحدث ═══════════════

describe("إنشاء الحدث (الإدارة)", () => {
  it("يُنشئ MarketItem+EventMeta بـitemType=EVENT وactive=false", async () => {
    const admin = await makeAdmin();
    const { marketItemId, eventMetaId } = await makeEvent(admin.id);

    const item = await prisma.marketItem.findUniqueOrThrow({ where: { id: marketItemId } });
    expect(item.itemType).toBe(MarketItemType.EVENT);
    expect(item.active).toBe(false);

    const meta = await prisma.eventMeta.findUniqueOrThrow({ where: { id: eventMetaId } });
    expect(meta.marketItemId).toBe(marketItemId);
    expect(meta.scope).toBe(EventScope.CIRCLES);
    expect(meta.publishedAt).toBeNull();
  });

  it("غير المدير لا ينشئ حدثًا", async () => {
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    await expect(makeEvent(teacher.id)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("الموعد النهائيّ لا يمكن أن يتساوى أو يتأخّر عن وقت الانطلاق", async () => {
    const admin = await makeAdmin();
    const now = new Date();
    const dep = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await expect(
      createEvent(admin.id, { nameAr: "ت", place: "م", departureAt: dep, consentDeadline: dep, pricePoints: 0 }, prisma),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ═══════════════ نشر الحدث ═══════════════

describe("نشر الحدث", () => {
  it("يُفعّل MarketItem ويضبط publishedAt", async () => {
    const admin = await makeAdmin();
    const { marketItemId, eventMetaId } = await makeEvent(admin.id);

    await publishEvent(admin.id, eventMetaId, prisma);

    const item = await prisma.marketItem.findUniqueOrThrow({ where: { id: marketItemId } });
    expect(item.active).toBe(true);

    const meta = await prisma.eventMeta.findUniqueOrThrow({ where: { id: eventMetaId } });
    expect(meta.publishedAt).not.toBeNull();
  });

  it("غير المدير لا ينشر", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    const other = await createUser(prisma, { roles: [Role.TEACHER] });
    await expect(publishEvent(other.id, eventMetaId, prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });
});

// ═══════════════ موافقة وليّ الأمر ═══════════════

describe("موافقة وليّ الأمر", () => {
  it("يسجّل الموافقة ويُنشئ Purchase (مجانيّ)", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    await publishEvent(admin.id, eventMetaId, prisma);

    const { student, guardian } = await makeStudentWithGuardian();

    const result = await submitConsent(guardian.id, {
      eventMetaId,
      studentId: student.id,
      decision: "APPROVED",
      emergencyPhone: "0500000001",
      acceptedTerms: true,
    }, prisma);

    expect(result.consentId).toBeTruthy();
    expect(result.purchaseId).toBeTruthy();

    const consent = await prisma.eventConsent.findUniqueOrThrow({ where: { id: result.consentId } });
    expect(consent.decision).toBe(ConsentDecision.APPROVED);
    expect(consent.guardianUserId).toBe(guardian.id);

    // سجلّ تاريخيّ
    const hist = await prisma.consentHistory.findMany({ where: { consentId: result.consentId } });
    expect(hist).toHaveLength(1);
    expect(hist[0].decision).toBe(ConsentDecision.APPROVED);
  });

  it("يرفض وليّ أمرٍ بلا ولاية على الطالب", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    await publishEvent(admin.id, eventMetaId, prisma);

    const { student } = await makeStudentWithGuardian();
    const stranger = await makeGuardian(); // لا ولاية له

    await expect(
      submitConsent(stranger.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "0500000001", acceptedTerms: true }, prisma),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("يرفض الموافقة على حدثٍ غير منشور", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    // لا نشر
    const { student, guardian } = await makeStudentWithGuardian();

    await expect(
      submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "050", acceptedTerms: true }, prisma),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("يقبل تعديل القرار (APPROVED → REJECTED) ويُضيف للسجلّ التاريخيّ", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    await publishEvent(admin.id, eventMetaId, prisma);
    const { student, guardian } = await makeStudentWithGuardian();

    await submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "0500000001", acceptedTerms: true }, prisma);
    await submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "REJECTED", emergencyPhone: "0500000001", acceptedTerms: false }, prisma);

    const consent = await prisma.eventConsent.findUniqueOrThrow({
      where: { eventMetaId_studentId: { eventMetaId, studentId: student.id } },
    });
    expect(consent.decision).toBe(ConsentDecision.REJECTED);

    const hist = await prisma.consentHistory.findMany({ where: { consentId: consent.id } });
    expect(hist).toHaveLength(2);
  });

  it("الشروط: تُطلب إن كان لها نصّ، ولا تُطلب إن خلت منه", async () => {
    const admin = await makeAdmin();
    const { student, guardian } = await makeStudentWithGuardian();
    const approve = async (consentText: string) => {
      const { eventMetaId } = await makeEvent(admin.id, { consentText });
      await publishEvent(admin.id, eventMetaId, prisma);
      return submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "0500000001", acceptedTerms: false }, prisma);
    };
    await expect(approve("يلتزم بالموعد.")).rejects.toThrow(/الشروط/);
    expect((await approve("")).consentId).toBeTruthy();
  });

  it("إعادة الموافقة على رحلةٍ بنقاط لا تخصم ثانيةً", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id, { pricePoints: 10 });
    await publishEvent(admin.id, eventMetaId, prisma);
    const { student, guardian } = await makeStudentWithGuardian();
    const send = (decision: "APPROVED" | "REJECTED") => submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision, emergencyPhone: "0500000001", acceptedTerms: true }, prisma);

    const first = await send("APPROVED");
    expect(await send("APPROVED")).toEqual(first);
    await send("REJECTED");
    expect(await send("APPROVED")).toEqual(first);
    expect(await prisma.pointTransaction.findMany({ where: { studentId: student.id } })).toMatchObject([{ amount: -10 }]);
    expect(await prisma.purchase.count({ where: { studentId: student.id } })).toBe(1);
  });

  it("يرفض الموافقة بلا رقم طوارئ", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    await publishEvent(admin.id, eventMetaId, prisma);
    const { student, guardian } = await makeStudentWithGuardian();

    await expect(
      submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "  ", acceptedTerms: true }, prisma),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ═══════════════ لوحة الإدارة ═══════════════

describe("لوحة الإدارة", () => {
  it("listConsentsForEvent تُرجع سجلّات الموافقة", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    await publishEvent(admin.id, eventMetaId, prisma);
    const { student, guardian } = await makeStudentWithGuardian();

    await submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "0500000001", acceptedTerms: true }, prisma);

    const rows = await listConsentsForEvent(admin.id, eventMetaId, prisma);
    expect(rows).toHaveLength(1);
    expect(rows[0].decision).toBe(ConsentDecision.APPROVED);
  });

  it("busList يُرجع الموافقين فقط مع رقم الطوارئ", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    await publishEvent(admin.id, eventMetaId, prisma);

    const { student: s1, guardian: g1 } = await makeStudentWithGuardian();
    const { student: s2, guardian: g2 } = await makeStudentWithGuardian();

    await submitConsent(g1.id, { eventMetaId, studentId: s1.id, decision: "APPROVED", emergencyPhone: "0500000001", acceptedTerms: true }, prisma);
    await submitConsent(g2.id, { eventMetaId, studentId: s2.id, decision: "REJECTED", emergencyPhone: "0500000002", acceptedTerms: false }, prisma);

    const result = await busList(admin.id, eventMetaId, prisma);
    expect(result.students).toHaveLength(1);
    expect(result.students[0].studentId).toBe(s1.id);
    expect(result.students[0].emergencyPhone).toBe("0500000001");
  });

  it("eventStats يعيد الأعداد الصحيحة", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id, { capacity: 10 });
    await publishEvent(admin.id, eventMetaId, prisma);

    const { student, guardian } = await makeStudentWithGuardian();
    await submitConsent(guardian.id, { eventMetaId, studentId: student.id, decision: "APPROVED", emergencyPhone: "050", acceptedTerms: true }, prisma);

    const stats = await eventStats(admin.id, eventMetaId, prisma);
    expect(stats.approved).toBe(1);
    expect(stats.rejected).toBe(0);
    expect(stats.total).toBe(10);
  });
});

// ═══════════════ رابط الدعوة ═══════════════

describe("رابط الدعوة", () => {
  it("generateInvite ينشئ رمزًا فريدًا ثمّ resolveInvite يتحقّق منه", async () => {
    const admin = await makeAdmin();
    const { eventMetaId } = await makeEvent(admin.id);
    const guardian = await makeGuardian();

    const { token, validUntil } = await generateInvite(admin.id, guardian.id, eventMetaId, prisma);
    expect(token).toHaveLength(64);
    expect(validUntil).toBeInstanceOf(Date);

    const resolved = await resolveInvite(token, prisma);
    expect(resolved.guardianUserId).toBe(guardian.id);
    expect(resolved.eventMetaId).toBe(eventMetaId);
  });

  it("رمزٌ غير موجود يُرمي ValidationError", async () => {
    await expect(resolveInvite("not-a-real-token-xx", prisma)).rejects.toBeInstanceOf(ValidationError);
  });
});
