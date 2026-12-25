import { describe, expect, it } from "vitest";

import { digitVariants, hasForeignDigits, toLatinDigits } from "../digits";
import { arNum, fmtDate, formatAyah, hijri } from "../format";
import { canonicalEmail, normalizeSaudiPhone } from "../phone";
import { bothCalendars, clock, fullDate, hijriDayMonth, hijriMonthYear, num, percent, weekday } from "../ui-format";

describe("formatAyah", () => {
  it("آيةٌ واحدة في سورة", () => {
    expect(formatAyah(1, 1)).toBe("الفاتحة 1");
  });

  it("مدًى داخل السورة الواحدة (سطرٌ متوسّط)", () => {
    expect(formatAyah(1, 1, 1, 6)).toBe("الفاتحة 1 – 6");
  });

  it("مدًى عابرٌ لسورتين", () => {
    expect(formatAyah(112, 1, 114, 6)).toBe("الإخلاص 1 – الناس 6");
  });

  it("الحدّ الأدنى (السورة 1)", () => {
    expect(formatAyah(1, 7)).toBe("الفاتحة 7");
  });

  it("الحدّ الأقصى (السورة 114، آخر آية)", () => {
    expect(formatAyah(114, 6)).toBe("الناس 6");
  });

  it("مدًى منطبقٌ على آيةٍ واحدة يُعرض مفردًا", () => {
    expect(formatAyah(2, 5, 2, 5)).toBe("البقرة 5");
  });

  it("أرقامٌ إنجليزيّة", () => {
    expect(arNum(2026)).toBe("2026");
  });
});

describe("الأرقام إنجليزيّة بكلّ اللغات", () => {
  it("المحوّل: عربيّة وفارسيّة ونسبة وفواصل، وما عداها كما هو", () => {
    expect(toLatinDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789 0123456789");
    expect(toLatinDigits("٧٫٥٪ من ١٬٢٣٤")).toBe("7.5% من 1,234");
    expect(toLatinDigits("الأحد، حلقة النور")).toBe("الأحد، حلقة النور");
    expect(digitVariants("حلقة ٣")).toEqual(["حلقة 3", "حلقة ٣"]);
  });

  it("المحفوظ بالعربيّة يُعرض بالإنجليزيّة", () => {
    expect(arNum("٣ أسطر")).toBe("3 أسطر");
  });

  it.each(["ar", "en", "ru"] as const)("الأعداد والتواريخ والأوقات: %s", (locale) => {
    const shown = [
      num(12345.5, locale), percent(82, locale), clock("2026-12-23T09:40:00Z", locale), weekday("2026-12-23", locale), hijriDayMonth("2026-12-23", locale),
      bothCalendars("2026-12-23", locale), hijriMonthYear("2026-12-23", locale), fmtDate("2026-12-23", locale), ...Object.values(fullDate("2026-12-23", locale)),
    ].join(" ");
    expect(hasForeignDigits(shown), shown).toBe(false);
    expect(shown).toMatch(/23/);
  });

  it("العربيّة: «12,345.5» و«82%» والهجريّ «14 رجب 1448»", () => {
    expect(num(12345.5, "ar")).toBe("12,345.5");
    expect(percent(82, "ar")).toBe("82%");
    expect(hijri("2026-12-23")).toContain("14 رجب 1448");
  });

  it("رقم الجوال يُقبل بالأرقام العربيّة", () => {
    expect(normalizeSaudiPhone("٠٥٠٠٠٠٠١١١")).toBe("966500000111");
    expect(canonicalEmail("٠٥٠٠٠٠٠١١١")).toBe(canonicalEmail("0500000111"));
  });
});
