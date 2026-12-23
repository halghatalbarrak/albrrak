import { describe, it, expect } from "vitest";
import { homeFor, getContexts } from "../home-for";

describe("homeFor", () => {
  it("مدير المنصّة → رئيسيّة الإدارة دائمًا (بغضّ النظر عن المدّكر)", () => {
    expect(homeFor({ roles: ["SUPER_ADMIN"], muddakirStaff: [] })).toMatchObject({ redirect: "/admin", context: "circles" });
    expect(homeFor({ roles: ["SUPER_ADMIN"], muddakirStaff: ["MANAGER"] })).toMatchObject({ redirect: "/admin", context: "circles" });
    expect(homeFor({ roles: ["CIRCLE_MANAGER"], muddakirStaff: [] })).toMatchObject({ redirect: "/admin", context: "circles" });
  });

  it("مدير مُدّكِر فقط (بلا دورٍ عامّ) → مركز المدّكر", () => {
    expect(homeFor({ roles: [], muddakirStaff: ["MANAGER"] })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
    expect(homeFor({ roles: [], muddakirStaff: ["ADMIN"] })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
  });

  it("مشرف مُدّكِر → مركز المدّكر", () => {
    expect(homeFor({ roles: [], muddakirStaff: ["SUPERVISOR"] })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
  });

  it("معلّم + مدير مُدّكِر: بحلقات → يبقى مع مبدّل؛ بلا حلقات → مركز المدّكر", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherHasCircles: true })).toMatchObject({ redirect: null, context: "circles" });
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherHasCircles: false })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherHasCircles: undefined })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
  });

  it("معلّم + مشرف مُدّكِر: بلا حلقات → مركز المدّكر؛ بحلقات → يبقى", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["SUPERVISOR"] })).toMatchObject({ redirect: "/admin/muddakir", context: "muddakir" });
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: ["SUPERVISOR"], teacherHasCircles: true })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("معلّم فقط (بلا مدّكر) → لوحة المعلّم", () => {
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: [], teacherHasCircles: true })).toMatchObject({ redirect: null, context: "circles" });
    expect(homeFor({ roles: ["TEACHER"], muddakirStaff: [], teacherHasCircles: false })).toMatchObject({ redirect: null, context: "circles" });
  });

  it("وليّ أمر → صفحة الولي", () => {
    expect(homeFor({ roles: ["GUARDIAN"], muddakirStaff: [] })).toMatchObject({ redirect: "/guardian", context: "student" });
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

  it("معلّم + مشرف مُدّكِر → سياقان [حلقات، مُدّكِر]", () => {
    expect(getContexts(["TEACHER"], ["SUPERVISOR"])).toEqual(["circles", "muddakir"]);
  });

  it("مشرف مُدّكِر فقط (بلا دورٍ عامّ) → [مُدّكِر]", () => {
    expect(getContexts([], ["SUPERVISOR"])).toEqual(["muddakir"]);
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
