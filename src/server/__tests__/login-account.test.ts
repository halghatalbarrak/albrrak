import { Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { emailVariants } from "@/lib/phone";
import { landingAfterLogin } from "@/lib/home-for";
import { type AuthProvider } from "../auth-provider";
import { AuthorizationError, ValidationError } from "../errors";
import { resolvePhoneInvite } from "../event-consent";
import { ensureLogin } from "../login-account";
import { findStudentIdByPhone } from "../muddakir-legacy";
import { addHafizToMuddakir } from "../muddakir-add-hafiz";
import { completeActivation, getActivationStatus, resetPassword, updateUser } from "../user-management";
import { createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

/** خدمة دخولٍ في الذاكرة: تحفظ البريد وكلمة السرّ، فيُختبر الدخول حقيقةً لا أثره. */
function memoryAuth() {
  const users = new Map<string, { email: string; password?: string }>();
  let n = 0;
  const provider: AuthProvider = {
    async createAuthUser({ email }) {
      if ([...users.values()].some((u) => u.email === email)) throw Object.assign(new Error("email_exists"), { status: 422 });
      const authId = `mem-${++n}`;
      users.set(authId, { email });
      return { authId };
    },
    async setPassword({ authId, password }) { users.get(authId)!.password = password; },
    async deleteAuthUser({ authId }) { users.delete(authId); },
    async updateEmail({ authId, email }) { users.get(authId)!.email = email; },
    async findAuthUser({ email }) { return { authId: [...users].find(([, u]) => u.email === email)![0] }; },
    async generateMagicLink({ email }) { return { actionLink: `magic:${email}` }; },
  };
  /** كما تفعل صفحة الدخول: يجرّب صيغ الرقم، ويعيد صاحب الحساب. */
  const signIn = async (phone: string, password: string) => {
    for (const email of emailVariants(phone)) {
      const hit = [...users].find(([, u]) => u.email === email && u.password === password);
      if (hit) return prisma.user.findUnique({ where: { authId: hit[0] } });
    }
    return null;
  };
  return { provider, signIn, users };
}

const admin = () => createUser(prisma, { roles: [Role.SUPER_ADMIN] });
const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;
const guardian = (data: { phone: string | null; email?: string | null; authId?: string | null; birthDate?: Date }) =>
  prisma.user.create({ data: { nameAsInId: "وليّ تجريبي", gender: "MALE", roles: [Role.GUARDIAN], ...data } });

describe("من الإضافة إلى الدخول", () => {
  it("حافظٌ يُضاف ⟵ رابط ⟵ كلمة سرّ ⟵ يدخل بأيّ صيغةٍ لرقمه", async () => {
    const auth = memoryAuth();
    await prisma.program.upsert({ where: { key: "MUDDAKIR" }, update: {}, create: { key: "MUDDAKIR", nameAr: "المُدَّكِر" } });
    const added = await addHafizToMuddakir((await admin()).id, { name: "حافظ تجريبي", phone: "966500000011", birthDate: "2000-01-01" }, prisma, auth.provider);
    if (added.login.state !== "CREATED") throw new Error(added.login.state);
    await completeActivation(tokenOf(added.login.url), "password-1", prisma, auth.provider);
    for (const typed of ["0500000011", "+966500000011", "966500000011", "500000011"]) expect((await auth.signIn(typed, "password-1"))?.id).toBe(added.userId);
  });

  it("الجوال المسجّل بصيغة ‎+966 يُكشف تكراره، فلا يُنشأ سجلٌّ ثانٍ للشخص نفسه", async () => {
    await prisma.program.upsert({ where: { key: "MUDDAKIR" }, update: {}, create: { key: "MUDDAKIR", nameAr: "المُدَّكِر" } });
    const { student, user } = await createStudent(prisma);
    await prisma.user.update({ where: { id: user.id }, data: { phone: "+966500000012" } });
    await expect(addHafizToMuddakir((await admin()).id, { name: "مكرّر", phone: "966500000012" }, prisma, memoryAuth().provider)).rejects.toBeInstanceOf(ValidationError);
    expect(await findStudentIdByPhone("966500000012")).toBe(student.id);
  });

  it("بلا جوال أو بلا تاريخ ميلاد ⟵ يُضاف ويُذكر السبب، ولا حساب", async () => {
    await prisma.program.upsert({ where: { key: "MUDDAKIR" }, update: {}, create: { key: "MUDDAKIR", nameAr: "المُدَّكِر" } });
    const auth = memoryAuth(), actor = (await admin()).id;
    expect((await addHafizToMuddakir(actor, { name: "أ" }, prisma, auth.provider)).login.state).toBe("NO_PHONE");
    expect((await addHafizToMuddakir(actor, { name: "ب", phone: "966500000013" }, prisma, auth.provider)).login.state).toBe("NO_BIRTHDATE");
    expect(auth.users.size).toBe(0);
  });

  it("وليّ أمرٍ بلا حساب، وابنه دون ١٣ يحمل رقمه ⟵ رابطٌ من المدير ⟵ يدخل هو", async () => {
    const auth = memoryAuth();
    const g = await guardian({ phone: "+966500000014", email: "u966500000014@albrrak.app" });
    const { user: son } = await createStudent(prisma);
    await prisma.user.update({ where: { id: son.id }, data: { phone: "+966500000014", birthDate: new Date("2018-01-01") } });
    const { activationUrl } = await resetPassword((await admin()).id, g.id, prisma, auth.provider);
    await completeActivation(tokenOf(activationUrl), "password-2", prisma, auth.provider);
    expect((await auth.signIn("0500000014", "password-2"))?.id).toBe(g.id);
  });

  it("الرابط الجديد يُبطل القديم", async () => {
    const auth = memoryAuth(), actor = (await admin()).id;
    const g = await guardian({ phone: "+966500000015", email: "u966500000015@albrrak.app" });
    const first = await resetPassword(actor, g.id, prisma, auth.provider);
    const second = await resetPassword(actor, g.id, prisma, auth.provider);
    await expect(getActivationStatus(tokenOf(first.activationUrl))).rejects.toBeInstanceOf(ValidationError);
    await expect(completeActivation(tokenOf(first.activationUrl), "password-3", prisma, auth.provider)).rejects.toBeInstanceOf(ValidationError);
    await expect(getActivationStatus(tokenOf(second.activationUrl))).resolves.toBeTruthy();
  });

  it("تغيير الجوال ⟵ يدخل بالجديد لا بالقديم", async () => {
    const auth = memoryAuth(), actor = (await admin()).id;
    const g = await guardian({ phone: "+966500000016", email: "u966500000016@albrrak.app" });
    await completeActivation(tokenOf((await resetPassword(actor, g.id, prisma, auth.provider)).activationUrl), "password-4", prisma, auth.provider);
    await updateUser(actor, g.id, { phone: "0500000017" }, prisma, auth.provider);
    expect((await auth.signIn("0500000017", "password-4"))?.id).toBe(g.id);
    expect(await auth.signIn("0500000016", "password-4")).toBeNull();
  });
});

describe("ensureLogin", () => {
  it("دون ١٣ ⟵ ٤٠٣ بلا حساب", async () => {
    const auth = memoryAuth();
    const u = await guardian({ phone: "+966500000018", birthDate: new Date(Date.now() - 12 * 365 * 86_400_000) });
    await expect(ensureLogin(u.id, prisma, auth.provider)).rejects.toBeInstanceOf(AuthorizationError);
    expect(auth.users.size).toBe(0);
  });

  it("بلا جوال، أو جوالٌ هو هويّة دخول غيره، أو حسابٌ معطّل ⟵ يُرفض بسببه", async () => {
    const auth = memoryAuth();
    await guardian({ phone: "+966500000019", email: "u966500000019@albrrak.app" });
    const none = await guardian({ phone: null }), taken = await guardian({ phone: "0500000019" }), off = await guardian({ phone: "0500000020" });
    await prisma.user.update({ where: { id: off.id }, data: { isActive: false } });
    for (const u of [none, taken, off]) await expect(ensureLogin(u.id, prisma, auth.provider)).rejects.toBeInstanceOf(ValidationError);
    expect(auth.users.size).toBe(0);
  });

  it("حسابٌ يتيمٌ بالبريد نفسه يُستعمل، ولا يُستعمل إن كان لغيره", async () => {
    const auth = memoryAuth();
    const { authId } = await auth.provider.createAuthUser({ email: "u966500000021@albrrak.app", phone: "" });
    const g = await guardian({ phone: "+966500000021" });
    await ensureLogin(g.id, prisma, auth.provider);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: g.id } })).authId).toBe(authId);
  });

  it("حسابٌ أُنشئ من دعوة رحلة ⟵ يُصحَّح بريده فيدخل بجواله", async () => {
    const auth = memoryAuth();
    const { authId } = await auth.provider.createAuthUser({ email: "p966500000022@phoneauth.albrrak.local", phone: "" });
    const g = await guardian({ phone: "+966500000022", email: "p966500000022@phoneauth.albrrak.local", authId });
    await completeActivation(tokenOf((await resetPassword((await admin()).id, g.id, prisma, auth.provider)).activationUrl), "password-5", prisma, auth.provider);
    expect((await auth.signIn("0500000022", "password-5"))?.id).toBe(g.id);
  });
});

describe("دعوة الرحلة لوليٍّ مسجّل", () => {
  it("تُدخله بحسابه هو، ولا تعطي دوره لابنه الذي يحمل رقمه", async () => {
    const auth = memoryAuth();
    const { student, user: son } = await createStudent(prisma);
    await prisma.user.update({ where: { id: son.id }, data: { phone: "0500000023" } });
    const g = await guardian({ phone: "+966500000023", email: "u966500000023@albrrak.app" });
    const lists = await Promise.all([prisma.nationality.create({ data: { nameAr: "تجربة" } }), prisma.guardianRelation.create({ data: { nameAr: "أب تجريبي", ordinal: 1 } })]);
    await prisma.application.create({
      data: {
        nameAsInId: "ابن تجريبي", nationalIdEnc: "x", nationalityId: lists[0].id, birthDate: new Date("2016-01-01"), gender: "MALE", guardianPhone: "0500000023", guardianGender: "MALE",
        guardianRelationId: lists[1].id, emergencyName: "تجربة", emergencyPhone: "0500000024", emergencyRelationId: lists[1].id, status: "ACCEPTED", studentId: student.id,
      },
    });
    await prisma.phoneInvite.create({ data: { token: "t1", studentIds: [student.id], eventMetaId: "e1", validUntil: new Date(Date.now() + 86_400_000) } });
    expect((await resolvePhoneInvite("t1", "https://example.test", prisma, auth.provider)).actionLink).toBe("magic:u966500000023@albrrak.app");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: son.id } })).roles).not.toContain(Role.GUARDIAN);
    expect(await prisma.guardianLink.count({ where: { guardianId: g.id, studentId: student.id } })).toBe(1);
  });
});

describe("أوّل صفحةٍ بعد الدخول", () => {
  it("لكلٍّ صفحته", () => {
    expect(landingAfterLogin({ roles: ["STUDENT"], isMuddakirHafiz: true })).toBe("/muddakir");
    expect(landingAfterLogin({ roles: ["GUARDIAN"] })).toBe("/guardian");
    expect(landingAfterLogin({ roles: ["STUDENT"] })).toBe("/me");
    expect(landingAfterLogin({ roles: ["TEACHER", "GUARDIAN"] })).toBe("/me");
    expect(landingAfterLogin({ roles: [], muddakirStaff: ["SUPERVISOR"] })).toBe("/me");
  });
});
