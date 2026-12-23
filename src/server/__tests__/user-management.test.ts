import { ActivationPurpose, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  completeActivation,
  createStaff,
  getActivationStatus,
  listUsers,
  resetPassword,
  setActive,
  setRoles,
  softDeleteUser,
  updateUser,
} from "../user-management";
import { AuthorizationError, ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { fakeAuthProvider } from "../testing/auth";
import { createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const tech = () => createUser(prisma, { roles: [Role.TECH_ADMIN] });
const superAdmin = () => createUser(prisma, { roles: [Role.SUPER_ADMIN] });

describe("إدارة المستخدمين — الوصول للمشرف/المدير التقنيّ فقط", () => {
  it("فاعلٌ بلا صلاحية (معلّم) ← يُرفض في كلّ عمليّة", async () => {
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    await expect(listUsers(teacher.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      createStaff(teacher.id, { name: "س", phone: "0555000111", roles: [Role.TEACHER] }, prisma, fakeAuthProvider),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("المدير التقنيّ يسرد كلّ المستخدمين مع علم «طالب؟»", async () => {
    const t = await tech();
    const rows = await listUsers(t.id, prisma);
    expect(rows.some((r) => r.id === t.id && r.roles.includes(Role.TECH_ADMIN))).toBe(true);
  });
});

describe("إضافة كادر", () => {
  it("المدير التقنيّ ينشئ كادراً ← حساب + authId + رابط تفعيل ACTIVATE", async () => {
    const t = await tech();
    const res = await createStaff(
      t.id, { name: "معلّمٌ جديد", phone: "0555000222", roles: [Role.TEACHER] }, prisma, fakeAuthProvider,
    );
    expect(res.activationUrl).toContain("/activate?token=");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: res.userId } });
    expect(user.authId).toBeTruthy();
    expect(user.roles).toEqual([Role.TEACHER]);
    const link = await prisma.activationLink.findFirstOrThrow({ where: { userId: res.userId } });
    expect(link.purpose).toBe(ActivationPurpose.ACTIVATE);
    expect(link.usedAt).toBeNull();
  });

  it("جوالٌ مكرّرٌ ← يُرفض", async () => {
    const t = await tech();
    await createStaff(t.id, { name: "أ", phone: "0555000333", roles: [Role.TEACHER] }, prisma, fakeAuthProvider);
    await expect(
      createStaff(t.id, { name: "ب", phone: "0555000333", roles: [Role.RECITER] }, prisma, fakeAuthProvider),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("نفس الرقم بصيغتين مختلفتين (05… ثمّ +9665…) ← يُكشف التكرار برسالةٍ واضحة (لا «خطأ داخلي»)", async () => {
    const t = await tech();
    const ok = await createStaff(t.id, { name: "أسامة", phone: "0500000000", roles: [Role.TEACHER] }, prisma, fakeAuthProvider);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ok.userId } });
    expect(user.phone).toBe("+966500000000"); // يُخزَّن موحّداً
    const err = await createStaff(t.id, { name: "أسامة", phone: "+966500000000", roles: [Role.TEACHER] }, prisma, fakeAuthProvider)
      .catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).message).toContain("مسجّل");
  });

  it("فشلُ إنشاء المصادقة بتكرارٍ (HTTP 422) ← رسالةٌ واضحةٌ لا «خطأ داخلي»", async () => {
    const t = await tech();
    const dupProvider = {
      async createAuthUser() { const e = new Error("User already registered"); (e as { status?: number }).status = 422; throw e; },
      async setPassword() {},
      async deleteAuthUser() {},
      async updateEmail() {},
      async findAuthUser() { return { authId: "" }; },
      async generateMagicLink() { return { actionLink: "" }; },
    };
    const err = await createStaff(t.id, { name: "مكرّر", phone: "0533000111", roles: [Role.TEACHER] }, prisma, dupProvider)
      .catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).message).toContain("مسجّل");
  });

  it("فشل حفظ المستخدم بعد إنشاء الدخول ← يُحذف حساب الدخول تعويضاً (لا حساب يتيم)", async () => {
    const t = await tech();
    // حسابٌ قائمٌ بـauthId معيّن؛ ثمّ نجبر المزوّر على إعادة نفس authId فيفشل حفظ المستخدم (تفرّد authId).
    await createUser(prisma, { roles: [Role.TEACHER], authId: "auth-orphan-clash" });
    const deleted: string[] = [];
    const clashProvider = {
      async createAuthUser() { return { authId: "auth-orphan-clash" }; },
      async setPassword() {},
      async deleteAuthUser({ authId }: { authId: string }) { deleted.push(authId); },
      async updateEmail() {},
      async findAuthUser() { return { authId: "" }; },
      async generateMagicLink() { return { actionLink: "" }; },
    };
    await expect(
      createStaff(t.id, { name: "يتيم", phone: "0577000111", roles: [Role.TEACHER] }, prisma, clashProvider),
    ).rejects.toBeTruthy();
    // استُدعي الحذف التعويضيّ بالـauthId المُنشأ للتوّ.
    expect(deleted).toEqual(["auth-orphan-clash"]);
    // ولم يبقَ أثرٌ للمستخدم (المعاملة ارتدّت).
    expect(await prisma.user.count({ where: { phone: "+966577000111" } })).toBe(0);
  });

  it("مشرفٌ عامّ لا ينشئ مديراً تقنيّاً (أعلى من دوره) ← يُرفض", async () => {
    const s = await superAdmin();
    await expect(
      createStaff(s.id, { name: "ج", phone: "0555000444", roles: [Role.TECH_ADMIN] }, prisma, fakeAuthProvider),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });
});

describe("تعطيل/تفعيل", () => {
  it("لا يعطّل الفاعل نفسه ← يُرفض", async () => {
    const t = await tech();
    await expect(setActive(t.id, t.id, false, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("لا يُعطَّل آخر مدير تقنيّ فعّال ← يُرفض", async () => {
    const t = await tech();          // الوحيد التقنيّ
    const s = await superAdmin();    // يملك إدارة المستخدمين
    await expect(setActive(s.id, t.id, false, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("تعطيل كادرٍ عاديّ ← ينجح", async () => {
    const t = await tech();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    const res = await setActive(t.id, staff.id, false, prisma);
    expect(res.isActive).toBe(false);
  });
});

describe("تعديل الأدوار — الحُرّاس الصارمة", () => {
  it("لا يعدّل الفاعل أدوار نفسه ← يُرفض", async () => {
    const t = await tech();
    await expect(setRoles(t.id, t.id, [Role.TECH_ADMIN, Role.CIRCLE_MANAGER], prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("لا يمنح دوراً أعلى من دوره (مشرفٌ يمنح TECH_ADMIN) ← يُرفض", async () => {
    const s = await superAdmin();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    await expect(setRoles(s.id, staff.id, [Role.TECH_ADMIN], prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("لا يُنزع آخر مدير تقنيّ فعّال ← يُرفض", async () => {
    const t = await tech();          // الوحيد التقنيّ (هدف)
    const s = await superAdmin();    // فاعل
    await expect(setRoles(s.id, t.id, [Role.SUPER_ADMIN], prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("ترقيةٌ مسموحة (تقنيٌّ يرقّي معلّماً إلى مدير حلقات) ← تنجح", async () => {
    const t = await tech();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    const res = await setRoles(t.id, staff.id, [Role.CIRCLE_MANAGER], prisma);
    expect(res.roles).toEqual([Role.CIRCLE_MANAGER]);
  });
});

describe("إعادة تعيين كلمة السرّ + التفعيل العامّ", () => {
  it("إعادة التعيين تولّد رابط RESET؛ ومن بلا حساب دخول ← يُرفض", async () => {
    const t = await tech();
    const staff = await createStaff(t.id, { name: "د", phone: "0555000555", roles: [Role.TEACHER] }, prisma, fakeAuthProvider);
    const r = await resetPassword(t.id, staff.userId, prisma);
    expect(r.activationUrl).toContain("/activate?token=");

    const noLogin = await createUser(prisma, { roles: [Role.TEACHER], authId: null });
    await expect(resetPassword(t.id, noLogin.id, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("رابطٌ صالح ← يضبط كلمة السرّ ويصير مستعمَلاً؛ وإعادة استعماله ← تُرفض", async () => {
    const t = await tech();
    const staff = await createStaff(t.id, { name: "هـ", phone: "0555000666", roles: [Role.TEACHER] }, prisma, fakeAuthProvider);
    const token = new URL(staff.activationUrl).searchParams.get("token")!;

    expect((await getActivationStatus(token, prisma)).purpose).toBe(ActivationPurpose.ACTIVATE);
    await completeActivation(token, "password123", prisma, fakeAuthProvider);

    const link = await prisma.activationLink.findFirstOrThrow({ where: { token } });
    expect(link.usedAt).not.toBeNull();
    await expect(completeActivation(token, "password123", prisma, fakeAuthProvider)).rejects.toBeInstanceOf(ValidationError);
    await expect(getActivationStatus(token, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("كلمة سرٍّ قصيرة ← تُرفض", async () => {
    const t = await tech();
    const staff = await createStaff(t.id, { name: "و", phone: "0555000777", roles: [Role.TEACHER] }, prisma, fakeAuthProvider);
    const token = new URL(staff.activationUrl).searchParams.get("token")!;
    await expect(completeActivation(token, "short", prisma, fakeAuthProvider)).rejects.toBeInstanceOf(ValidationError);
  });

  it("رابطٌ منتهٍ ← يُرفض", async () => {
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    const token = "expired-token-abc";
    await prisma.activationLink.create({
      data: { userId: staff.id, token, purpose: ActivationPurpose.ACTIVATE, expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(getActivationStatus(token, prisma)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("تعديل بيانات المستخدم (updateUser)", () => {
  it("تعديل الاسم ← يُحفَظ", async () => {
    const t = await tech();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    await updateUser(t.id, staff.id, { name: "اسمٌ جديد" }, prisma);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: staff.id } });
    expect(updated.nameAsInId).toBe("اسمٌ جديد");
  });

  it("جوالٌ مكرّرٌ من مستخدمٍ آخر ← يُرفض", async () => {
    const t = await tech();
    await createStaff(t.id, { name: "أ", phone: "0555100001", roles: [Role.TEACHER] }, prisma, fakeAuthProvider);
    const staff2 = await createUser(prisma, { roles: [Role.RECITER] });
    await expect(updateUser(t.id, staff2.id, { phone: "0555100001" }, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("فاعلٌ بلا صلاحية (معلّم) ← يُرفض", async () => {
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    const other = await createUser(prisma, { roles: [Role.RECITER] });
    await expect(updateUser(teacher.id, other.id, { name: "ب" }, prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("مستخدمٌ محذوف ← يُرفض", async () => {
    const t = await tech();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.user.update({ where: { id: staff.id }, data: { deletedAt: new Date() } });
    await expect(updateUser(t.id, staff.id, { name: "ج" }, prisma)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("الحذف الناعم (softDeleteUser)", () => {
  it("حذف كادرٍ عاديّ ← يضبط deletedAt/isActive=false", async () => {
    const t = await tech();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    await softDeleteUser(t.id, staff.id, prisma);
    const deleted = await prisma.user.findUniqueOrThrow({ where: { id: staff.id } });
    expect(deleted.deletedAt).not.toBeNull();
    expect(deleted.isActive).toBe(false);
    expect(deleted.deletedById).toBe(t.id);
  });

  it("لا يحذف الفاعل نفسه ← يُرفض", async () => {
    const t = await tech();
    await expect(softDeleteUser(t.id, t.id, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("مستخدمٌ بدور STUDENT ← يُرفض", async () => {
    const t = await tech();
    const student = await createUser(prisma, { roles: [Role.STUDENT] });
    await expect(softDeleteUser(t.id, student.id, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("آخر مشرف عام فعّال ← يُرفض", async () => {
    const t = await tech();
    const s = await superAdmin(); // الوحيد
    await expect(softDeleteUser(t.id, s.id, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("لديه حلقة نشطة ← يُرفض", async () => {
    const t = await tech();
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    const circle = await prisma.circle.create({ data: { nameAr: `حلقة-${Date.now()}`, timeSlot: "ASR", gender: "MALE" } });
    await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
    await expect(softDeleteUser(t.id, teacher.id, prisma)).rejects.toBeInstanceOf(ValidationError);
  });

  it("مستخدمٌ محذوفٌ فعلاً ← يُرفض بـ userAlreadyDeleted", async () => {
    const t = await tech();
    const staff = await createUser(prisma, { roles: [Role.TEACHER] });
    await softDeleteUser(t.id, staff.id, prisma);
    await expect(softDeleteUser(t.id, staff.id, prisma)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("إصلاح تعارض الأدوار في setRoles", () => {
  it("مستخدمٌ متعارضٌ (أدوار + مدّكر) — تقليص الأدوار ← مسموح", async () => {
    const t = await tech();
    // نبني الحالة المتعارضة مباشرةً في قاعدة البيانات (تجاوز الحرّاس).
    const staff = await createUser(prisma, { roles: [Role.TEACHER, Role.CIRCLE_MANAGER] });
    // نضيف طاقم مدّكر مباشرةً (لأنّ assignStaff يفرض الحصر — نحاكيه يدويّاً).
    await prisma.muddakirStaff.create({ data: { userId: staff.id, role: "MANAGER", assignedBy: t.id } });
    // الحالة الآن: [TEACHER, CIRCLE_MANAGER] + مدّكر = تعارض
    // التعديل: نُبقي دوراً واحداً (أقل تعارضاً) ← يجب أن ينجح
    const res = await setRoles(t.id, staff.id, [Role.TEACHER], prisma);
    expect(res.roles).toEqual([Role.TEACHER]);
  });
});

describe("نافذة الأدوار (§٦)", () => {
  it("وليّ الأمر لا يسقط دوره بحفظ أدوار الكادر، وكلّ تغييرٍ في سجلّ التدقيق", async () => {
    const t = await tech();
    const user = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const { student } = await createStudent(prisma);
    await prisma.guardianLink.create({ data: { guardianId: user.id, studentId: student.id, status: "ACTIVE" } });

    const res = await setRoles(t.id, user.id, [Role.TEACHER], prisma);
    expect(new Set(res.roles)).toEqual(new Set([Role.TEACHER, Role.GUARDIAN]));
    await setRoles(t.id, user.id, [Role.TEACHER, Role.GUARDIAN], prisma); // بلا تغيير ⟵ بلا سطر
    const log = await prisma.auditLog.findMany({ where: { entity: "User", entityId: user.id } });
    expect(log).toHaveLength(1);
    expect(log[0].actorId).toBe(t.id);
  });

  it("دور الطالب يُمنع دون ١٣ ويُمنح بعدها", async () => {
    const t = await tech();
    const { student } = await createStudent(prisma);
    const { userId } = await prisma.student.findUniqueOrThrow({ where: { id: student.id } });
    const born = async (years: number) => {
      const d = new Date();
      d.setUTCFullYear(d.getUTCFullYear() - years);
      await prisma.user.update({ where: { id: userId }, data: { birthDate: d, roles: { set: [] } } });
    };
    await born(10);
    await expect(setRoles(t.id, userId, [Role.STUDENT], prisma)).rejects.toMatchObject({ key: "studentRoleFrom13" });
    await born(15);
    expect((await setRoles(t.id, userId, [Role.STUDENT], prisma)).roles).toEqual([Role.STUDENT]);
  });

  it("المحذوف لا يظهر في القائمة", async () => {
    const t = await tech();
    const user = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.user.update({ where: { id: user.id }, data: { deletedAt: new Date() } });
    expect((await listUsers(t.id, prisma)).some((r) => r.id === user.id)).toBe(false);
  });
});
