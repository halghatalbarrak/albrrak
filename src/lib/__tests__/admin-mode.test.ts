import { describe, expect, it } from "vitest";
import { modeHome, modesFor, pathMode, type ModeUser } from "../admin-mode";

const u = (roles: string[], muddakirStaff: string[] = []): ModeUser => ({ roles, muddakirStaff });

describe("من يرى مفتاح الوضعين", () => {
  it.each([
    ["المشرف العام", u(["SUPER_ADMIN"]), ["circles", "muddakir"]],
    ["مدير الحلقات", u(["CIRCLE_MANAGER"]), ["circles", "muddakir"]],
    ["معلّمٌ يدير المُدَّكِر", u(["TEACHER"], ["MANAGER"]), ["circles", "muddakir"]],
    ["معلّمٌ فقط", u(["TEACHER"]), ["circles"]],
    ["معلّمٌ في حلقته حفّاظ", { ...u(["TEACHER"]), teachesMuddakir: true }, ["circles", "muddakir"]],
    ["مدير المُدَّكِر فقط", u([], ["MANAGER"]), ["muddakir"]],
    ["إداريّ المُدَّكِر", u([], ["ADMIN"]), ["muddakir"]],
    ["مشرف المُدَّكِر", u(["ARIF"]), ["muddakir"]],
    ["مختبِرٌ أو وليّ أمر", u(["GUARDIAN"], ["EXAMINER"]), []],
    ["مسجّل القيد", u(["REGISTRAR"]), []],
  ])("%s", (_, who, modes) => expect(modesFor(who)).toEqual(modes));
});

describe("رئيسيّة كلّ وضع", () => {
  it.each([
    [u(["SUPER_ADMIN"]), "/admin", "/admin/muddakir/overview"],
    [u(["TEACHER"], ["MANAGER"]), "/admin/unified", "/admin/muddakir/overview"],
    [{ ...u(["TEACHER"]), teachesMuddakir: true }, "/admin/unified", "/admin/muddakir/attendance"],
    [u(["TEACHER", "ARIF"]), "/admin/unified", "/admin/muddakir"], // المشرف: حفّاظه وحدهم
  ])("%#", (who, circles, muddakir) => {
    expect(modeHome("circles", who)).toBe(circles);
    expect(modeHome("muddakir", who)).toBe(muddakir);
  });
});

describe("وضع الصفحة", () => {
  it.each([
    ["/admin", "circles"], ["/admin/report/today", "circles"], ["/admin/attendance-lock", "circles"], ["/admin/analytics", "circles"],
    ["/admin/muddakir", "muddakir"], ["/admin/muddakir/staff", "muddakir"], ["/muddakir/supervisor", "muddakir"],
    ["/admin/students", "circles"], ["/admin/muddakir/students", "muddakir"], ["/admin/students/x/placement", null], ["/admin/events", null], ["/admin/users", null], ["/admin/holidays", null], ["/", null],
  ])("%s ⟵ %s", (path, mode) => expect(pathMode(path)).toBe(mode));
});
