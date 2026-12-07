/**
 * بذر قاعدة بيانات E2E — يُشغَّل من CI قبل اختبارات Playwright.
 * يُنشئ بيانات ثابتة المعرّفات (idempotent: لا يفشل عند التكرار).
 * لا أسماء حقيقية — بيانات اختبار فقط.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// معرّفات ثابتة — يستخدمها ملف spec.ts
export const E2E = {
  MGR_AUTH: "e2e-mgr-auth-fixed",
  SUP_AUTH: "e2e-sup-auth-fixed",
  MGR_USER: "e2e-user-mgr",
  SUP_USER: "e2e-user-sup",
  S1_USER:  "e2e-user-s1",
  S2_USER:  "e2e-user-s2",
  S3_USER:  "e2e-user-s3",
  S4_USER:  "e2e-user-s4",
  S5_USER:  "e2e-user-s5",
  S1_STU:   "e2e-stu-s1",
  S2_STU:   "e2e-stu-s2",
  S3_STU:   "e2e-stu-s3",
  S4_STU:   "e2e-stu-s4",
  S5_STU:   "e2e-stu-s5",
};

async function upsertUser(id, authId, phone, roles) {
  await prisma.user.upsert({
    where: { id },
    update: {},
    create: { id, authId: authId ?? undefined, nameAsInId: `E2E-${id}`, gender: "MALE", roles, phone: phone ?? undefined },
  });
}

async function upsertStudent(id, userId) {
  await prisma.student.upsert({
    where: { id },
    update: {},
    create: { id, userId, state: "IN_MARAQI" },
  });
}

async function ensureStaff(userId, role) {
  const existing = await prisma.muddakirStaff.findFirst({ where: { userId, role, endedAt: null } });
  if (!existing) {
    await prisma.muddakirStaff.create({ data: { userId, role, assignedBy: E2E.MGR_USER } });
  }
}

async function main() {
  // ١) مدير البرنامج (SUPER_ADMIN + MANAGER)
  await upsertUser(E2E.MGR_USER, E2E.MGR_AUTH, null, ["SUPER_ADMIN"]);
  await ensureStaff(E2E.MGR_USER, "MANAGER");

  // ٢) مشرف (TEACHER + SUPERVISOR)
  await upsertUser(E2E.SUP_USER, E2E.SUP_AUTH, null, ["TEACHER"]);
  await ensureStaff(E2E.SUP_USER, "SUPERVISOR");

  // ٣) طلاب للاختبارات (غير ملتحقين بمُدّكِر)
  await upsertUser(E2E.S1_USER, null, "966500000001", []);
  await upsertStudent(E2E.S1_STU, E2E.S1_USER);

  await upsertUser(E2E.S4_USER, null, "966500000004", []);
  await upsertStudent(E2E.S4_STU, E2E.S4_USER);

  await upsertUser(E2E.S5_USER, null, "966500000005", []);
  await upsertStudent(E2E.S5_STU, E2E.S5_USER);

  // ٤) طالب للاستيراد مع جوال فقط (س٢ — صفٌّ ثالث بعمر صالح)
  await upsertUser(E2E.S2_USER, null, "966500000002", []);
  await upsertStudent(E2E.S2_STU, E2E.S2_USER);

  // ٥) طالب مُلتحق ومقفول (للاختبار ج): MuddakirProfile + MuddakirDay في الماضي
  await upsertUser(E2E.S3_USER, null, "966500000003", []);
  await upsertStudent(E2E.S3_STU, E2E.S3_USER);

  const prof = await prisma.muddakirProfile.findUnique({ where: { studentId: E2E.S3_STU } });
  if (!prof) {
    await prisma.muddakirProfile.create({ data: { studentId: E2E.S3_STU, track: 1 } });
  }
  const pastDay = await prisma.muddakirDay.findFirst({ where: { studentId: E2E.S3_STU } });
  if (!pastDay) {
    // يوم في الماضي البعيد لضمان القفل
    await prisma.muddakirDay.create({
      data: { studentId: E2E.S3_STU, dayDate: new Date("2026-01-01"), status: "OPEN" },
    });
  }

  console.log("E2E seed complete.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
