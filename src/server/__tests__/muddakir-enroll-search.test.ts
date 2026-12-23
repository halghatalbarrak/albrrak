import { MuddakirFaceState, MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as muddakir } from "@/app/api/muddakir/route";
import { POST as enrollable } from "@/app/api/muddakir/enrollable/route";
import { GET as staffPage } from "@/app/api/muddakir/staff/route";
import { GET as tathbitPage } from "@/app/api/muddakir/admin/route";
import { GET as supervisorPage } from "@/app/api/muddakir/supervisor/route";
import { enrollInMuddakir, assignSupervisor } from "../muddakir-enrollment";
import { HALF_QURAN_FACES } from "../muddakir-staff";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// غير الملحق بالمُدَّكِر لا يظهر في صفحاته إلا من بحث «إلحاق طالب من الحلقات». كلّ الأسماء وهميّة.

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

let seq = 0;
async function actor(roles: Role[], staff?: MuddakirStaffRole) {
  const authId = `authsub-enroll-search-${++seq}`;
  const user = await createUser(prisma, { roles, authId, isActive: true });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { user, jwt: await mintJwt(authId) };
}

async function scaffold() {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  const other = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, other.id);
  const add = async (name: string, phone: string | null = null, programId = other.id) => {
    const { student, user } = await createStudent(prisma);
    await prisma.user.update({ where: { id: user.id }, data: { nameAsInId: name, phone, birthDate: new Date("2000-01-01") } });
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId } });
    return { id: student.id, userId: user.id };
  };
  return { mud, other, circle, add, manager: await actor([Role.CIRCLE_MANAGER]) };
}

const search = async (jwt: string, body: object) => {
  const res = await enrollable(new Request("http://x/api", { method: "POST", headers: { authorization: `Bearer ${jwt}` }, body: JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as { results: { studentId: string; name: string; circleName: string | null }[]; more: boolean } };
};
const get = async (route: (req: Request) => Promise<Response>, jwt: string) => {
  const res = await route(new Request("http://x/api", { headers: { authorization: `Bearer ${jwt}` } }));
  expect(res.status).toBe(200);
  return res.text();
};

describe("بحث الإلحاق", () => {
  it("لا اسم قبل ثلاثة أحرف ولا برقمٍ ناقص", async () => {
    const s = await scaffold();
    await s.add("سالم التجريبي", "+966500000111");
    for (const q of ["", "  ", "سا", "س ا", "سَاَ", "050", "05000001", "966", "+96650000"])
      expect((await search(s.manager.jwt, { q })).body).toEqual({ results: [], more: false });
    expect((await search(s.manager.jwt, {})).body.results).toEqual([]);
  });

  it("بالاسم: بلا اعتبارٍ للهمزات والتشكيل، وبكلماتٍ متفرّقة، ومعه حلقته لا جواله", async () => {
    const s = await scaffold();
    const a = await s.add("أنس محمد التجريبي", "+966500000111");
    await s.add("خالد الوهمي");
    for (const q of ["انس", "أَنَس", "انس التجريبي"]) {
      const { body } = await search(s.manager.jwt, { q });
      expect(body).toEqual({ results: [{ studentId: a.id, name: "أنس محمد التجريبي", circleName: s.circle.nameAr }], more: false });
    }
  });

  it("بالجوال كاملاً بأيّ صيغة، أو بجوال وليّه", async () => {
    const s = await scaffold();
    const own = await s.add("سالم التجريبي", "+966500000111");
    for (const q of ["0500000111", "٠٥٠٠٠٠٠١١١", "+966 50 000 0111", "00966500000111", "500000111"])
      expect((await search(s.manager.jwt, { q })).body.results.map((r) => r.studentId)).toEqual([own.id]);
    const child = await s.add("ماجد التجريبي");
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    await prisma.user.update({ where: { id: guardian.id }, data: { phone: "+966500000222" } });
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: child.id } });
    expect((await search(s.manager.jwt, { q: "0500000222" })).body.results.map((r) => r.studentId)).toEqual([child.id]);
  });

  it("عشر نتائج على الأكثر مع التنبيه إلى الباقي", async () => {
    const s = await scaffold();
    for (let i = 0; i < 12; i++) await s.add(`طالب وهمي ${i}`);
    const { body } = await search(s.manager.jwt, { q: "وهمي" });
    expect(body.results).toHaveLength(10);
    expect(body.more).toBe(true);
  });

  it("لا يعرض الملحق بالمُدَّكِر ولا المحذوف", async () => {
    const s = await scaffold();
    await s.add("سالم الملحق", null, s.mud.id);
    const gone = await s.add("سالم المحذوف");
    await prisma.student.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    expect((await search(s.manager.jwt, { q: "سالم" })).body.results).toEqual([]);
  });

  it("الفتح من الطلبات: المعرّف يعيد الاسم، والمجهول لا شيء", async () => {
    const s = await scaffold();
    const a = await s.add("سالم التجريبي");
    expect((await search(s.manager.jwt, { studentId: a.id })).body.results[0]).toMatchObject({ studentId: a.id, name: "سالم التجريبي" });
    expect((await search(s.manager.jwt, { studentId: "none" })).body.results).toEqual([]);
  });

  it("الصلاحيات: مدير المنصّة ومدير البرنامج وإداريّه، وغيرهم ٤٠٣", async () => {
    await scaffold();
    for (const a of [await actor([Role.SUPER_ADMIN]), await actor([], MuddakirStaffRole.MANAGER), await actor([], MuddakirStaffRole.ADMIN)])
      expect((await search(a.jwt, { q: "سالم" })).status).toBe(200);
    for (const a of [await actor([Role.ARIF]), await actor([Role.TEACHER]), await actor([Role.STUDENT]), await actor([], MuddakirStaffRole.SUPERVISOR), await actor([], MuddakirStaffRole.EXAMINER)])
      expect((await search(a.jwt, { q: "سالم" })).status).toBe(403);
  });
});

describe("بقيّة صفحات المُدَّكِر", () => {
  it("لا اسم لطالبٍ غير ملحق، لا من الحلقات ولا ممّن خرج من البرنامج", async () => {
    const s = await scaffold();
    const sup = await actor([Role.ARIF]);
    const enroll = async (name: string) => {
      const h = await s.add(name);
      await enrollInMuddakir({ studentId: h.id, actorId: s.manager.user.id });
      await assignSupervisor({ studentId: h.id, supervisorId: sup.user.id, actorId: s.manager.user.id });
      await prisma.muddakirFace.createMany({ data: Array.from({ length: HALF_QURAN_FACES }, (_, i) => ({ studentId: h.id, page: i + 1, state: MuddakirFaceState.IN_RIBAT })) });
      await prisma.muddakirDegreeRaise.create({ data: { studentId: h.id, bySupervisorId: sup.user.id, fromDegree: 1, toDegree: 2, atKhatma: 1 } });
      return h;
    };
    await enroll("حافظ باقٍ");
    const left = await enroll("حافظ خارج");
    await prisma.enrollment.updateMany({ where: { studentId: left.id, endedAt: null }, data: { endedAt: new Date() } });
    await prisma.enrollment.create({ data: { studentId: left.id, circleId: s.circle.id, programId: s.other.id } });
    const outsider = await s.add("طالب حلقات");
    for (const h of [left, outsider]) await prisma.user.update({ where: { id: h.userId }, data: { isActive: true } });

    for (const [route, jwt] of [[muddakir, s.manager.jwt], [muddakir, sup.jwt], [staffPage, s.manager.jwt], [tathbitPage, s.manager.jwt], [supervisorPage, s.manager.jwt], [supervisorPage, sup.jwt]] as const) {
      const body = await get(route, jwt);
      expect(body).toContain("حافظ باقٍ");
      expect(body).not.toContain("حافظ خارج");
      expect(body).not.toContain("طالب حلقات");
    }
    expect(await get(tathbitPage, s.manager.jwt)).toContain("حافظ سابق"); // السجلّ باقٍ بلا اسم
  });

  it("المعلّم الذي هو طالبٌ أيضاً يبقى في قائمة الإسناد", async () => {
    const s = await scaffold();
    const both = await s.add("معلم وطالب");
    await prisma.user.update({ where: { id: both.userId }, data: { isActive: true, roles: { set: [Role.TEACHER, Role.STUDENT] } } });
    expect(await get(staffPage, s.manager.jwt)).toContain("معلم وطالب");
  });
});
