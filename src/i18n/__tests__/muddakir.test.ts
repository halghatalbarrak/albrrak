import { describe, expect, it } from "vitest";

import { muddakirAr, stageLabel, tMuddakir } from "../ar/muddakir";

describe("قاموس المُدَّكِر (العربيّة)", () => {
  it("يستدعى بمفتاح", () => {
    expect(tMuddakir("programName")).toBe("مُدَّكِر");
    expect(tMuddakir("roleHafiz")).toBe("الحافظ");
    expect(tMuddakir("pillarRibat")).toBe("الربط");
  });

  it("المصطلحات الملزَمة حاضرة (§2): الحافظ/المشرف/المختبِر/المدير", () => {
    expect([
      tMuddakir("roleHafiz"),
      tMuddakir("roleSupervisor"),
      tMuddakir("roleExaminer"),
      tMuddakir("roleManager"),
    ]).toEqual(["الحافظ", "المشرف", "المختبِر", "المدير"]);
  });

  it("لا تظهر «طالب» ولا «عريف» في أي نصٍّ للمستخدم (§0.5)", () => {
    // عنوان البحث وحده مستثنى بطلب محمد: من في الحلقات طالبٌ لم يصر حافظاً بعد.
    const { enrollFromCircles, ...rest } = muddakirAr;
    expect(enrollFromCircles).toBe("إلحاق طالب من الحلقات");
    const all = Object.values(rest).join(" | ");
    expect(all).not.toMatch(/طالب/);
    expect(all).not.toMatch(/عريف/);
  });

  it("stageLabel يستعمل القاموس والأرقام الإنجليزيّة", () => {
    expect(stageLabel(1)).toBe("المرحلة 1");
    expect(stageLabel(6)).toBe("المرحلة 6");
  });

  it("مفاتيح النقل المشتركة (PR-1c) تُرجع نصّها الأصليّ حرفاً بحرف", () => {
    expect(tMuddakir("login")).toBe("دخول");
    expect(tMuddakir("loading")).toBe("…جارٍ التحميل");
    expect(tMuddakir("loadFailed")).toBe("تعذّر التحميل.");
    expect(tMuddakir("retry")).toBe("إعادة");
    expect(tMuddakir("genericError")).toBe("تعذّر.");
    expect(tMuddakir("needLogin")).toBe("تحتاج دخولًا.");
    expect(tMuddakir("crumbHome")).toBe("الرئيسة");
    expect(tMuddakir("crumbAdmin")).toBe("الإدارة");
    expect(tMuddakir("hafizOnlyNote")).toBe("هذه الشاشة للحافظ الملتحق بمُدَّكِر.");
    expect(tMuddakir("repAria")).toBe("تكرار");
  });
});
