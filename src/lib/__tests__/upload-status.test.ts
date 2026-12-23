import { describe, expect, it } from "vitest";
import { addDays, hijriMonthDays, hijriParts, isCircleDay } from "../hijri-month";
import { uploadDeadline, uploadStatus, uploadTotals, type UploadDayInput } from "../upload-status";

const base: UploadDayInput = {
  date: "2026-12-22", today: "2026-12-23", startedOn: "2026-01-01", recorded: false, uploadedAt: null,
  deadline: uploadDeadline("2026-12-22", "17:30", 60),
};
const at = (t: string) => Date.parse(`2026-12-22T${t}:00+03:00`);

describe("حالة رفع اليوم", () => {
  it("الموعد = نهاية الحلقة + ساعة بتوقيت مكّة", () => {
    expect(new Date(base.deadline).toISOString()).toBe("2026-12-22T15:30:00.000Z");
  });
  it("في الموعد تماماً ✓، وبعده بدقيقة متأخر", () => {
    expect(uploadStatus({ ...base, recorded: true, uploadedAt: at("18:30") })).toBe("ok");
    expect(uploadStatus({ ...base, recorded: true, uploadedAt: at("18:31") })).toBe("late");
  });
  it("رُصد ولم يُحفظ وقته ⟵ لا يُخمَّن", () => {
    expect(uploadStatus({ ...base, recorded: true })).toBe("untimed");
  });
  it("لم يرفع · إجازة · اليوم · قادم · قبل بدء الحلقة", () => {
    expect(uploadStatus(base)).toBe("miss");
    expect(uploadStatus({ ...base, date: "2026-12-18" })).toBe("off"); // الجمعة
    expect(uploadStatus({ ...base, date: "2026-12-23" })).toBe("today");
    expect(uploadStatus({ ...base, date: "2026-12-24" })).toBe("none");
    expect(uploadStatus({ ...base, startedOn: "2026-12-23" })).toBe("none");
  });
  it("الالتزام لا يحسب اليوم الجاري ولا الإجازة", () => {
    expect(uploadTotals(["ok", "late", "untimed", "miss", "off", "today", "none"])).toEqual({ uploaded: 3, due: 4, late: 1, missed: 1, pct: 75 });
    expect(uploadTotals(["off", "today"]).pct).toBeNull();
  });
});

describe("الشهر الهجريّ", () => {
  it("يبدأ باليوم الأوّل وينتهي قبل الشهر التالي", () => {
    const days = hijriMonthDays("2026-12-23");
    expect(hijriParts(days[0]).day).toBe(1);
    expect(hijriParts(addDays(days[days.length - 1], 1)).day).toBe(1);
    expect(days).toContain("2026-12-23");
    expect([29, 30]).toContain(days.length);
  });
  it("أيّام الحلقات: الأحد إلى الخميس", () => {
    expect(isCircleDay("2026-12-20")).toBe(true); // الأحد
    expect(isCircleDay("2026-12-24")).toBe(true); // الخميس
    expect(isCircleDay("2026-12-25")).toBe(false); // الجمعة
    expect(isCircleDay("2026-12-26")).toBe(false); // السبت
  });
});
