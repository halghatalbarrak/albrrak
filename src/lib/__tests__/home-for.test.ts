import { describe, it, expect } from "vitest";
import { homeFor, getContexts } from "../home-for";

describe("homeFor", () => {
  it("مدير المنصّة → لوحة المدير (بغضّ النظر عن المدّكر)", () => {
    expect(homeFor({ roles: ["SUPER_ADMIN"], muddakirStaff: [] })).toMatchObject({ redirect: null, context: "circles" });
    expect(homeFor({ roles: ["SUPER_ADMIN"], muddakirStaff: ["MANAGER"] })).toMatchObject({ redirect: null, context: "circles" });
    expect(homeFor({ roles: ["CIRCLE_MANAGER"], muddakirStaff: [] })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("معلّم بحلقة → لوحة المعلّم", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: [], teacherHasCircles: true })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("معلّم بحلقة + مدير مُدّكِر → لوحة المعلّم (الحلقة لها الأولوية)", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherHasCircles: true })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("معلّم بلا حلقة بلا مُدّكِر → لوحة المعلّم", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: [], teacherHasCircles: false })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("معلّم بلا حلقة + مدير مُدّكِر → مركز المدّكر", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherHasCircles: false })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
  });

  it("معلّم بلا حلقة + إداريّ مُدّكِر → مركز المدّكر", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["ADMIN"], teacherHasCircles: false })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
  });

  it("بيانات الحلقة مجهولة → لوحة المعلّم مؤقّتًا", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherHasCircles: undefined })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("مدير مُدّكِر فقط (بلا دورٍ عامّ) → مركز المدّكر", () => {
    expect(homeFor({ roles: [], muddakirStaff: ["MANAGER"] })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
    expect(homeFor({ roles: [], muddakirStaff: ["ADMIN"] })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
  });

  it("مشرف/مختبِر مُدّكِر فقط (غير مدير) لا يُعيد توجيهاً", () => {
    // هذا يقع تحت منطق muddakirLanding الحاليّ، وليس homeFor
    const r = homeFor({ roles: [], muddakirStaff: ["SUPERVISOR"] });
    expect(r.redirect).toBeNull();
    expect(r.context).toBe("student");
  });

  it("مُسمِّع → لوحة المُسمِّع", () => {
    expect(homeFor({ roles: ["RECITER"], muddakirStaff: [] })).toMatchObject({ redirect: null, context: "reciter" });
  });

  it("مستخدم بلا دور → طالب", () => {
    expect(homeFor({ roles: [], muddakirStaff: [] })).toMatchObject({ redirect: null, context: "student" });
  });
});

describe("getContexts", () => {
  it("معلّم + مدير مُدّكِر → سياقان [حلقات، مُدّكِر]", () => {
    expect(getContexts(["TEACHER"], ["MANAGER"])).toEqual(["circles", "muddakir"]);
  });

  it("مدير المنصّة + مدير مُدّكِر → سياقان", () => {
    expect(getContexts(["SUPER_ADMIN"], ["MANAGER"])).toEqual(["circles", "muddakir"]);
  });

  it("معلّم فقط → سياقٌ واحد [حلقات]", () => {
    expect(getContexts(["TEACHER"], [])).toEqual(["circles"]);
  });

  it("مدير مُدّكِر فقط (بلا دورٍ عامّ) → سياقٌ واحد [مُدّكِر]", () => {
    expect(getContexts([], ["MANAGER"])).toEqual(["muddakir"]);
  });

  it("لا دورَ ولا طاقم → [طالب]", () => {
    expect(getContexts([], [])).toEqual(["student"]);
  });

  it("مُسمِّع → [حلقات]", () => {
    expect(getContexts(["RECITER"], [])).toEqual(["circles"]);
  });
});
