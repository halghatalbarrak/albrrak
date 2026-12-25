import { describe, expect, it } from "vitest";
import { khatmAr } from "@/i18n/ar/khatm";
import { khatmEn } from "@/i18n/en/khatm";
import { khatmRu } from "@/i18n/ru/khatm";
import { spanText } from "@/i18n/span";
import { addDays, hijriParts } from "../hijri-month";
import { hijriSpan, isLateKhatm, khatmTrend } from "../hijri-span";
import { khatmMessageLine, remainingText, trendText } from "../khatm-text";

const words = (d: Record<string, string>) => (k: string) => d[k]!;
const ar = words(khatmAr), en = words(khatmEn), ru = words(khatmRu);
const s = (years: number, months: number, days: number) => ({ years, months, days });

describe("المدّة بالتقويم الهجريّ", () => {
  it("سنواتٌ وأشهرٌ هجريّة كاملة، ثمّ الأيّام", () => {
    const from = "2026-06-16"; // ١ المحرّم ١٤٤٨
    expect(hijriParts(from)).toMatchObject({ day: 1, month: 1, year: 1448 });
    let to = from;
    while (hijriParts(to).year < 1450 || hijriParts(to).month < 6 || hijriParts(to).day < 4) to = addDays(to, 1);
    expect(hijriSpan(from, to)).toEqual(s(2, 5, 3));
  });
  it("يومٌ واحد، وشهرٌ ناقصٌ يوماً، ولا مدّة سالبة", () => {
    expect(hijriSpan("2026-06-16", "2026-06-17")).toEqual(s(0, 0, 1));
    expect(hijriSpan("2026-06-17", "2026-06-16")).toEqual(s(0, 0, 0));
    expect(hijriSpan("2026-06-16", "2026-06-16")).toEqual(s(0, 0, 0));
  });
  it("لا تنقص بمرور الأيّام: كلّ يومٍ بعد الذي قبله، والأيّام دون 30 دائماً", () => {
    let last = -1;
    for (let i = 1; i < 800; i++) {
      const x = hijriSpan("2026-07-14", addDays("2026-07-14", i));
      const rank = x.years * 372 + x.months * 31 + x.days;
      expect(rank).toBeGreaterThanOrEqual(last);
      expect(x.days).toBeLessThan(30);
      last = rank;
    }
  });
});

describe("صيغة المدّة", () => {
  it("العربية: المفرد والمثنّى والجمع والتمييز، بلا صفر", () => {
    expect(spanText(s(2, 5, 3), "ar")).toBe("سنتان و5 أشهر و3 أيام");
    expect(spanText(s(1, 1, 1), "ar")).toBe("سنة وشهر ويوم");
    expect(spanText(s(3, 0, 11), "ar")).toBe("3 سنوات و11 يوماً");
    expect(spanText(s(11, 11, 2), "ar")).toBe("11 سنة و11 شهراً ويومان");
    expect(spanText(s(0, 2, 0), "ar", "OBL")).toBe("شهرين");
    expect(spanText(s(0, 1, 0), "ar", "ACC")).toBe("شهراً");
  });
  it("الإنجليزية والروسية", () => {
    expect(spanText(s(2, 5, 3), "en")).toBe("2 years, 5 months and 3 days");
    expect(spanText(s(1, 0, 1), "en")).toBe("1 year and 1 day");
    expect(spanText(s(2, 5, 3), "ru")).toBe("2 года, 5 месяцев и 3 дня");
    expect(spanText(s(5, 1, 21), "ru")).toBe("5 лет, 1 месяц и 21 день");
  });
  it("«بقي»، وإن حلّ الموعد فلا مدّة سالبة", () => {
    expect(remainingText("2026-06-18", "2026-06-16", ar, "ar")).toBe("بقي يومان");
    expect(remainingText("2026-06-18", "2026-06-16", en, "en")).toBe("2 days left");
    expect(remainingText("2026-06-18", "2026-06-16", ru, "ru")).toBe("Осталось: 2 дня");
    for (const today of ["2026-06-18", "2026-06-19"]) expect(remainingText("2026-06-18", today, ar, "ar")).toBe("حلّ الموعد");
  });
});

describe("إشارة التقدّم", () => {
  const span = (n: number) => ({ years: 0, months: n, days: 9 });
  it("نصوصها بالعربية", () => {
    expect(trendText({ kind: "AHEAD", span: span(3), days: 90 }, ar, "ar")).toBe("↑ تحسن: سيختم قبل الموعد بـ3 أشهر");
    expect(trendText({ kind: "AHEAD", span: span(2), days: 60 }, ar, "ar")).toBe("↑ تحسن: سيختم قبل الموعد بشهرين");
    expect(trendText({ kind: "BEHIND", span: span(2), days: 60 }, ar, "ar")).toBe("↓ تأخر: تأخر موعده شهرين");
    expect(trendText({ kind: "BEHIND", span: s(0, 0, 9), days: 9 }, ar, "ar")).toBe("↓ تأخر: تأخر موعده 9 أيام");
    expect(trendText({ kind: "SAME" }, ar, "ar")).toBe("= على وتيرته");
    expect(trendText({ kind: "NOT_ENOUGH" }, ar, "ar")).toBe("لا يكفي للمقارنة");
  });
  it("الحدود: دون أسبوعٍ «على وتيرته»، وأكثر من 30 يوماً في قائمة المتابعة", () => {
    const at = (n: number) => addDays("2028-01-01", n);
    const trend = (n: number) => khatmTrend(at(n), at(0)).kind;
    expect([-7, -6, 0, 6, 7].map(trend)).toEqual(["AHEAD", "SAME", "SAME", "SAME", "BEHIND"]);
    expect(khatmTrend(at(0), null).kind).toBe("NOT_ENOUGH");
    const late = (n: number) => isLateKhatm({ kind: "DATE", date: at(n), previousDate: at(0) });
    expect([-40, 30, 31].map(late)).toEqual([false, false, true]);
    expect(isLateKhatm({ kind: "DATE", date: at(90), previousDate: null })).toBe(false);
  });
});

describe("سطر الختمة في الرسائل", () => {
  it("التاريخ والباقي والمنجز والإشارة، ولا سطر لمن لا موعد له", () => {
    const k = { kind: "DATE" as const, date: "2026-08-15", previousDate: "2026-10-20", remainingUnits: 9, holidaysThrough: null, donePct: 45 };
    const line = khatmMessageLine(k, ar, "2026-06-16")!;
    expect(line).toContain("15 أغسطس 2026");
    expect(line).toMatch(/بقي .*المنجز 45%.*سيختم قبل الموعد بشهرين/);
    expect(khatmMessageLine({ ...k, previousDate: null }, ar, "2026-06-16")).not.toContain("المقارنة");
    expect(khatmMessageLine({ kind: "NO_TRACK", donePct: 0 }, ar)).toBeNull();
    expect(khatmMessageLine(null, ar)).toBeNull();
  });
});
