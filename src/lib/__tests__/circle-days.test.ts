import { describe, expect, it } from "vitest";
import { addCircleDays, circleDaysBetween } from "../circle-days";
import { hijriParts } from "../hijri-month";
import { fullDate } from "../ui-format";

describe("أيّام الحلقة الفعليّة", () => {
  it("تتخطّى الجمعة والسبت", () => {
    expect(addCircleDays("2026-05-07", 1)).toBe("2026-05-10");
  });
  it("تتخطّى الإجازة كاملةً بطرفيها", () => {
    const h = [{ startsOn: "2026-05-10", endsOn: "2026-05-14" }];
    expect(addCircleDays("2026-05-07", 1, h)).toBe("2026-05-17");
    expect(circleDaysBetween("2026-05-03", "2026-05-17", h)).toBe(6);
  });
  it("إجازتان متداخلتان لا تُحسبان مرّتين", () => {
    const h = [{ startsOn: "2026-05-10", endsOn: "2026-05-14" }, { startsOn: "2026-05-12", endsOn: "2026-05-17" }];
    expect(addCircleDays("2026-05-07", 1, h)).toBe("2026-05-18");
  });
});

describe("fullDate — هجريٌّ وميلاديٌّ كاملان", () => {
  it("اليوم والتاريخ والشهر والسنة بكلّ لغة", () => {
    expect(fullDate("2026-12-23", "ar")).toEqual({ hijri: "الأربعاء 14 رجب 1448هـ", gregorian: "23 ديسمبر 2026م" });
    expect(fullDate("2026-12-23", "en")).toEqual({ hijri: "Wednesday 14 Rajab 1448 AH", gregorian: "23 December 2026" });
    expect(fullDate("2026-12-23", "ru").hijri).toMatch(/^среда 14 раджаб 1448 г\. х\.$/);
  });
  it("عبور السنة الهجريّة يغيّر السنة", () => {
    const next = addCircleDays("2026-06-15", 5);
    expect(hijriParts("2026-06-15").year).toBe(1447);
    expect(hijriParts(next)).toMatchObject({ year: 1448, month: 1 });
    expect(fullDate(next, "ar").hijri).toContain("محرم 1448هـ");
  });
});
