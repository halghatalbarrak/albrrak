import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Role } from "@prisma/client";

import { createUser, createStudent, createCircle } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";
import { fakeAuthProvider } from "../testing/auth";
import { createEvent, getOrCreatePhoneInvite, resolvePhoneInvite } from "../event-consent";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

async function seedEventWithStudents(phone: string, studentCount: number) {
  const admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
  const circle = await createCircle(prisma);

  const { eventMetaId } = await createEvent(admin.id, {
    nameAr: "رحلة اختبار",
    pricePoints: 0,
    place: "مكّة",
    departureAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    consentDeadline: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    targetCircleIds: [circle.id],
  });

  const studentIds: string[] = [];
  for (let i = 0; i < studentCount; i++) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({
      data: { studentId: student.id, circleId: circle.id },
    });
    const nat = await prisma.nationality.create({ data: { nameAr: `جنسية-${i}-${Date.now()}` } });
    const rel = await prisma.guardianRelation.create({ data: { nameAr: `صفة-${i}-${Date.now()}`, ordinal: i } });
    await prisma.application.create({
      data: {
        nameAsInId: `طالب-${i}`,
        nationalIdEnc: `enc${i}`,
        nationalityId: nat.id,
        birthDate: new Date("2010-01-01"),
        gender: "MALE",
        guardianPhone: phone,
        guardianGender: "MALE",
        guardianRelationId: rel.id,
        emergencyName: "أم الطالب",
        emergencyPhone: `059900000${i}`,
        emergencyRelationId: rel.id,
        status: "ACCEPTED",
        studentId: student.id,
      },
    });
    studentIds.push(student.id);
  }

  return { admin, circle, eventMetaId, studentIds };
}

describe("getOrCreatePhoneInvite", () => {
  it("يُنشئ رابطًا بمعرّفات الطلاب لجوالٍ معيّن", async () => {
    const phone = "+966501234567";
    const { admin, eventMetaId, studentIds } = await seedEventWithStudents(phone, 2);

    const result = await getOrCreatePhoneInvite(admin.id, phone, eventMetaId);
    expect(result.token).toBeDefined();
    expect(result.token.length).toBe(64);

    const inv = await prisma.phoneInvite.findUnique({ where: { token: result.token } });
    expect(inv?.studentIds).toEqual(expect.arrayContaining(studentIds));
    expect(inv?.eventMetaId).toBe(eventMetaId);
  });

  it("يُعيد الرابط القائم بدلًا من إنشاء رابطٍ جديد", async () => {
    const phone = "+966501234568";
    const { admin, eventMetaId } = await seedEventWithStudents(phone, 1);

    const first = await getOrCreatePhoneInvite(admin.id, phone, eventMetaId);
    const second = await getOrCreatePhoneInvite(admin.id, phone, eventMetaId);
    expect(first.token).toBe(second.token);

    const count = await prisma.phoneInvite.count({ where: { eventMetaId } });
    expect(count).toBe(1);
  });
});

describe("resolvePhoneInvite", () => {
  it("يُنشئ حساب وليّ أمر جديد عند أوّل فتح", async () => {
    const phone = "+966501234569";
    const { admin, eventMetaId, studentIds } = await seedEventWithStudents(phone, 2);

    const { token } = await getOrCreatePhoneInvite(admin.id, phone, eventMetaId);
    const { actionLink } = await resolvePhoneInvite(token, "https://albrrak.sa", prisma, fakeAuthProvider);

    expect(actionLink).toContain("fake-supabase.local");

    const sanitized = phone.replace(/\D/g, "");
    const derivedEmail = `p${sanitized}@phoneauth.albrrak.local`;
    const user = await prisma.user.findUnique({ where: { email: derivedEmail } });
    expect(user).not.toBeNull();
    expect(user?.roles).toContain(Role.GUARDIAN);

    for (const sId of studentIds) {
      const link = await prisma.guardianLink.findFirst({
        where: { guardianId: user!.id, studentId: sId, status: "ACTIVE" },
      });
      expect(link).not.toBeNull();
    }

    const inv = await prisma.phoneInvite.findUnique({ where: { token } });
    expect(inv?.visitCount).toBe(1);
    expect(inv?.resolvedUserId).toBe(user!.id);
  });

  it("لا يُنشئ GuardianLink مكرَّرًا عند فتح الرابط مرّتين", async () => {
    const phone = "+966501234570";
    const { admin, eventMetaId, studentIds } = await seedEventWithStudents(phone, 1);

    const { token } = await getOrCreatePhoneInvite(admin.id, phone, eventMetaId);
    await resolvePhoneInvite(token, "https://albrrak.sa", prisma, fakeAuthProvider);
    await resolvePhoneInvite(token, "https://albrrak.sa", prisma, fakeAuthProvider);

    const sanitized = phone.replace(/\D/g, "");
    const derivedEmail = `p${sanitized}@phoneauth.albrrak.local`;
    const user = await prisma.user.findUnique({ where: { email: derivedEmail } });
    const links = await prisma.guardianLink.findMany({
      where: { guardianId: user!.id, studentId: studentIds[0], status: "ACTIVE" },
    });
    expect(links.length).toBe(1);

    const inv = await prisma.phoneInvite.findUnique({ where: { token } });
    expect(inv?.visitCount).toBe(2);
  });

  it("يُضيف دور GUARDIAN لمستخدمٍ موجود لا يحمله", async () => {
    const phone = "+966501234571";
    const { admin, eventMetaId } = await seedEventWithStudents(phone, 1);

    const sanitized = phone.replace(/\D/g, "");
    const derivedEmail = `p${sanitized}@phoneauth.albrrak.local`;
    await prisma.user.create({
      data: {
        authId: "existing-auth",
        email: derivedEmail,
        phone,
        nameAsInId: "وليّ أمر موجود",
        gender: "MALE",
        roles: [],
      },
    });

    const { token } = await getOrCreatePhoneInvite(admin.id, phone, eventMetaId);
    await resolvePhoneInvite(token, "https://albrrak.sa", prisma, fakeAuthProvider);

    const user = await prisma.user.findUnique({ where: { email: derivedEmail } });
    expect(user?.roles).toContain(Role.GUARDIAN);
  });
});
