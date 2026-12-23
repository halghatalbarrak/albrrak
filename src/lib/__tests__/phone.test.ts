import { describe, expect, it } from "vitest";

import { normalizeSaudiPhone, canonicalEmail, legacyEmail, emailVariants, formatPhoneForDisplay } from "../phone";

describe("توحيد صيغة الجوال السعوديّ", () => {
  it("توحّد الصيغ المختلفة لنفس الرقم إلى E.164 (9665XXXXXXXX)", () => {
    const canon = "966500000000";
    expect(normalizeSaudiPhone("0500000000")).toBe(canon); // محليّ
    expect(normalizeSaudiPhone("+966500000000")).toBe(canon); // دوليّ بـ+
    expect(normalizeSaudiPhone("966500000000")).toBe(canon); // دوليّ بلا +
    expect(normalizeSaudiPhone("00966500000000")).toBe(canon); // بادئة 00
    expect(normalizeSaudiPhone("500000000")).toBe(canon); // بلا صفرٍ ولا مفتاح
    expect(normalizeSaudiPhone("+966 50 000 0000")).toBe(canon); // بمسافات
  });

  it("البريد الموحّد واحدٌ لكلّ الصيغ، والصيغتان متاحتان للمقارنة", () => {
    expect(canonicalEmail("0500000000")).toBe("u966500000000@albrrak.app");
    expect(canonicalEmail("+966500000000")).toBe("u966500000000@albrrak.app");
    expect(legacyEmail("0500000000")).toBe("u0500000000@albrrak.app");
    expect(emailVariants("0500000000")).toEqual(["u966500000000@albrrak.app", "u0500000000@albrrak.app"]);
  });
});

describe("صيغة عرض الجوال للواجهة", () => {
  it("تُظهر السعوديّ بـ+9665… مهما كانت صيغة تخزينه", () => {
    const disp = "+966500000000";
    expect(formatPhoneForDisplay("966500000000")).toBe(disp); // مخزّنٌ بلا + (حالة الإنتاج)
    expect(formatPhoneForDisplay("+966500000000")).toBe(disp); // مخزّنٌ بـ+
    expect(formatPhoneForDisplay("0500000000")).toBe(disp); // محليّ
    expect(formatPhoneForDisplay("00966500000000")).toBe(disp); // بادئة 00
    expect(formatPhoneForDisplay("500000000")).toBe(disp); // بلا صفرٍ ولا مفتاح
  });

  it("الفارغ ← سلسلةٌ فارغة، وغير المعروف يُعرض كما هو", () => {
    expect(formatPhoneForDisplay(null)).toBe("");
    expect(formatPhoneForDisplay(undefined)).toBe("");
    expect(formatPhoneForDisplay("")).toBe("");
    expect(formatPhoneForDisplay("+1 202 555 0100")).toBe("+1 202 555 0100"); // أجنبيّ — كما هو
  });
});
