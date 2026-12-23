import { ActivationPurpose, Gender, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthProvider } from "../auth-provider";
import { ValidationError } from "../errors";
import { decryptNationalId } from "../national-id";
import { createNewStudent, getNewStudentForm, parseNewStudent, type NewStudentForm, type NewStudentInput } from "../new-student";
import { createCircle, createProgram, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeAll(() => { process.env.NATIONAL_ID_ENC_KEY ??= Buffer.alloc(32, 7).toString("base64"); });
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

let seq = 0;
const provider = (): AuthProvider => ({
  createAuthUser: vi.fn(async () => ({ authId: `auth-${++seq}` })),
  setPassword: async () => {},
  deleteAuthUser: async () => {},
  updateEmail: async () => {},
  findAuthUser: async () => ({ authId: "" }),
  generateMagicLink: async () => ({ actionLink: "" }),
});

const FORM: NewStudentForm = {
  circles: [{ id: "c1", nameAr: "حلقة", teacher: null, timeSlot: "ASR" }],
  programs: [{ id: "p1", key: ProgramKey.MARAQI, nameAr: "مراقي" }],
  lessons: [],
  nationalities: [{ id: "n1", nameAr: "السعودية" }],
  schoolStages: [{ id: "s1", nameAr: "ابتدائي" }],
  profile: { idType: ["هوية وطنية", "بلا هوية"], familyStatus: ["مع الأب"], entityType: ["مدرسة"] },
};
const BODY = {
  nameAsInId: "طالب تجريبي", idType: "هوية وطنية", nationalId: "1000000000", nationalityId: "n1", gender: "MALE", birthDate: "2016-05-02",
  familyStatus: "مع الأب", schoolStageId: "s1", guardianPhone: "0500000001", guardianName: "وليّ تجريبي", circleId: "c1", entityType: "مدرسة",
  programId: "p1", reachedSurah: 97, reachedAyah: 1,
};

describe("parseNewStudent — كلّ حقلٍ إلزاميّ يُفحص في الخادم", () => {
  it("يقبل المكتمل ويوحّد الجوال", () => {
    expect(parseNewStudent(BODY, FORM)).toMatchObject({
      guardianPhone: "+966500000001", nationalId: "1000000000", nationality: "السعودية", schoolStage: "ابتدائي", maraqi: { reachedSurah: 97, reachedAyah: 1 },
    });
  });

  it.each([
    ["اسمٌ فارغ", { nameAsInId: " " }], ["هويةٌ ناقصة", { nationalId: "" }], ["هويةٌ وطنيّة لا تبدأ بـ١", { nationalId: "2000000000" }],
    ["حالةٌ أسريّة خارج القائمة", { familyStatus: "x" }], ["حلقةٌ ليست له", { circleId: "c9" }], ["تاريخٌ لا وجود له", { birthDate: "2016-02-31" }],
    ["ميلادٌ في المستقبل", { birthDate: "2999-01-01" }], ["جوالٌ ناقص", { guardianPhone: "05000" }], ["جنسٌ غير معروف", { gender: "X" }],
    ["سورةٌ خارج المصحف", { reachedSurah: 115 }],
  ])("يرفض: %s", (_n, change) => {
    expect(() => parseNewStudent({ ...BODY, ...change }, FORM)).toThrow(ValidationError);
  });

  it("«بلا هوية» لا تطلب رقماً، ولا تحفظه إن أُرسل", () => {
    expect(parseNewStudent({ ...BODY, idType: "بلا هوية" }, FORM).nationalId).toBeUndefined();
  });
});

describe("createNewStudent", () => {
  const years = (n: number) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - n); return d; };

  async function scaffold(role: Role = Role.CIRCLE_MANAGER) {
    const program = (await prisma.program.findUnique({ where: { key: ProgramKey.MARAQI } })) ?? (await createProgram(prisma, ProgramKey.MARAQI));
    const circle = await createCircle(prisma, program.id);
    const actor = await createUser(prisma, { roles: [role] });
    if (role === Role.TEACHER) await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: actor.id } });
    const input = (over: Partial<NewStudentInput> = {}): NewStudentInput => ({
      circleId: circle.id, programId: program.id, nameAsInId: "طالب تجريبي", gender: Gender.MALE, birthDate: years(9),
      guardianPhone: "+966500000001", guardianName: "وليّ تجريبي", nationalId: "1000000000", nationality: "السعودية", schoolStage: "ابتدائي", profile: null, ...over,
    });
    return { circle, actor, input };
  }

  it("يشفّر الهوية، ويعطي وليّ الأمر الجديد رابطاً، ولا رابط لمن دون ١٣ ولو كُتب جواله", async () => {
    const { actor, input } = await scaffold();
    const r = await createNewStudent(actor, input({ studentPhone: "+966500000002" }), prisma, provider());
    expect(r.links).toHaveLength(1);
    expect(r.links[0]).toMatchObject({ who: "GUARDIAN", name: "وليّ تجريبي", state: "CREATED" });
    const s = await prisma.student.findUniqueOrThrow({ where: { id: r.studentId }, include: { user: true } });
    expect(s.schoolStage).toBe("ابتدائي");
    expect(s.user.authId).toBeNull();
    expect(s.user.nationalId).not.toContain("1000000000");
    expect(decryptNationalId(s.user.nationalId!)).toBe("1000000000");
    const link = await prisma.activationLink.findFirstOrThrow();
    expect(r.links[0].url).toContain(link.token);
    expect(link.purpose).toBe(ActivationPurpose.ACTIVATE);
  });

  it("١٣ سنة فأكثر وله جوال: رابطان", async () => {
    const { actor, input } = await scaffold();
    const r = await createNewStudent(actor, input({ birthDate: years(15), studentPhone: "+966500000002" }), prisma, provider());
    expect(r.links.map((l) => [l.who, l.state])).toEqual([["GUARDIAN", "CREATED"], ["STUDENT", "CREATED"]]);
  });

  it("تعذّر إنشاء الحساب لا يُسقط الإضافة", async () => {
    const { actor, input } = await scaffold();
    const broken: AuthProvider = { ...provider(), createAuthUser: async () => { throw new Error("down"); } };
    const r = await createNewStudent(actor, input(), prisma, broken);
    expect(r.links[0]).toMatchObject({ state: "FAILED", url: null });
    expect(await prisma.student.count()).toBe(1);
  });

  it("لا رابط لحساب كادرٍ وإن كُتب جواله وليّاً، ولا للمعلّم على حسابٍ قائم", async () => {
    const { actor, input } = await scaffold();
    await createUser(prisma, { roles: [Role.SUPER_ADMIN], email: "u966500000001@albrrak.app" });
    const r = await createNewStudent(actor, input(), prisma, provider());
    expect(r.links[0]).toMatchObject({ state: "HAS_ACCOUNT", url: null });
    expect(await prisma.activationLink.count()).toBe(0);

    const t = await scaffold(Role.TEACHER);
    await createUser(prisma, { roles: [Role.GUARDIAN], email: "u966500000003@albrrak.app" });
    const r2 = await createNewStudent(t.actor, t.input({ guardianPhone: "+966500000003", nameAsInId: "طالب تجريبي ثانٍ", nationalId: "1000000001" }), prisma, provider());
    expect(r2.links[0]).toMatchObject({ state: "HAS_ACCOUNT", url: null });
  });

  it("المعلّم لا يضيف إلى حلقةٍ ليست له، ولا تظهر له في النموذج", async () => {
    const { actor, circle } = await scaffold(Role.TEACHER);
    const other = await scaffold();
    await expect(createNewStudent(actor, other.input(), prisma, provider())).rejects.toThrow();
    const form = await getNewStudentForm(actor.id, prisma);
    expect(form.circles.map((c) => c.id)).toEqual([circle.id]);
    expect(form.profile).toEqual({ idType: [], familyStatus: [], entityType: [] }); // القوائم فارغة حتى يملأها المدير
  });
});
