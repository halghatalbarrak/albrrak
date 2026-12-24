import { describe, expect, it } from "vitest";
import { hasStudentPage, homeFor, landingAfterLogin, roleHomes, type HomeForInput } from "../home-for";

const me = (roles: string[], extra: Partial<HomeForInput> = {}): HomeForInput => ({ roles, muddakirStaff: [], isMuddakirHafiz: false, student: null, ...extra });
const record = { id: "s1", state: "IN_MARAQI" };

describe("كلّ دورٍ يفتح على صفحته", () => {
  it.each([
    ["المدير التقنيّ", me(["TECH_ADMIN"]), "/admin"],
    ["المشرف العام", me(["SUPER_ADMIN"]), "/admin"],
    ["مدير الحلقات", me(["CIRCLE_MANAGER"]), "/admin"],
    ["المعلّم", me(["TEACHER"]), "/admin/unified"],
    ["المُسمِّع", me(["RECITER"]), "/admin/hasad"],
    ["العريف", me(["ARIF"]), "/admin/muddakir"],
    ["مدير المُدَّكِر", me([], { muddakirStaff: ["MANAGER"] }), "/admin/muddakir/overview"],
    ["إداريّ المُدَّكِر", me([], { muddakirStaff: ["ADMIN"] }), "/admin/muddakir/overview"],
    ["مشرف المُدَّكِر", me([], { muddakirStaff: ["SUPERVISOR"] }), "/admin/muddakir"],
    ["مختبِر المُدَّكِر", me([], { muddakirStaff: ["EXAMINER"] }), "/muddakir/recitation"],
    ["المانح", me(["DONOR"]), "/admin/donor"],
    ["أمين البيدر", me(["SELLER"]), "/sell"],
    ["الحافظ", me(["STUDENT"], { isMuddakirHafiz: true, student: record }), "/muddakir"],
    ["وليّ الأمر", me(["GUARDIAN"]), "/guardian"],
    ["الطالب", me(["STUDENT"], { student: record }), "/me"],
    ["مسمّع اليوم القرآنيّ", me([], { isListener: true }), "/listener"],
    ["وليّ أمرٍ مسمّع", me(["GUARDIAN"], { isListener: true }), "/guardian"],
  ])("%s", (_, who, href) => {
    expect(landingAfterLogin(who)).toBe(href);
    expect(homeFor(who)).toBe(href);
  });

  it("لا دور ولا سجلّ ⟵ «/» لا «صفحتي»، ومسجّل القيد كذلك", () => {
    expect(landingAfterLogin(me([]))).toBe("/");
    expect(landingAfterLogin(me(["REGISTRAR"]))).toBe("/");
    expect(homeFor(me([]))).toBeNull();
  });
});

describe("صاحب أكثر من دور: الأعلى أوّلاً، والبقيّة في متناوله", () => {
  it("المشرف العام وهو وليّ أمرٍ ومعلّمٌ وطاقم مُدَّكِر", () => {
    expect(roleHomes(me(["GUARDIAN", "TEACHER", "SUPER_ADMIN"], { muddakirStaff: ["MANAGER"] })).map((h) => h.href))
      .toEqual(["/admin", "/admin/muddakir/overview", "/admin/unified", "/guardian"]);
  });

  it("معلّمٌ ووليّ أمر ⟵ حلقته ثمّ أبناؤه", () => {
    expect(roleHomes(me(["GUARDIAN", "TEACHER"])).map((h) => h.href)).toEqual(["/admin/unified", "/guardian"]);
  });

  it("معلّمٌ في طاقم المُدَّكِر: بحلقةٍ ⟵ حلقته، وبلا حلقةٍ ⟵ المُدَّكِر، والدخول يمرّ بـ«/» ليُعرف ذلك", () => {
    const both = me(["TEACHER"], { muddakirStaff: ["SUPERVISOR"] });
    expect(landingAfterLogin(both)).toBe("/");
    expect(homeFor({ ...both, teacherHasCircles: true })).toBe("/admin/unified");
    expect(homeFor({ ...both, teacherHasCircles: false })).toBe("/admin/muddakir");
  });

  it("حافظٌ له أبناء ⟵ يومه ثمّ أبناؤه، ولا تُعَدّ «صفحتي» دوراً ثانياً", () => {
    expect(roleHomes(me(["STUDENT", "GUARDIAN"], { isMuddakirHafiz: true, student: record })).map((h) => h.key)).toEqual(["hafiz", "guardian"]);
  });
});

describe("«صفحتي» لصاحب سجلّ الطالب وحده", () => {
  it("السجلّ هو الحَكَم، ولو خالفه الدور", () => {
    expect(hasStudentPage(me(["SUPER_ADMIN"], { student: record }))).toBe(true);
    expect(hasStudentPage(me(["STUDENT", "SUPER_ADMIN"]))).toBe(false);
    expect(landingAfterLogin(me(["STUDENT"]))).toBe("/"); // دورٌ بلا سجلّ: لا دوران بين «/» و«/me»
  });
  it("سجلٌّ غير معروفٍ بعد ⟵ يُحكم بالدور", () => {
    expect(hasStudentPage({ roles: ["STUDENT"] })).toBe(true);
    expect(hasStudentPage({ roles: ["TEACHER"] })).toBe(false);
  });
});
