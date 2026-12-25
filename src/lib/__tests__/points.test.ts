import { describe, expect, it } from "vitest";

import { dailyPoints, DEFAULT_POINTS as V, hasadPoints, quranDayPoints, type DailyInput } from "../points";

const day = (n: number) => `2026-05-${String(n).padStart(2, "0")}`;
const days = (...list: [DailyInput["ward"], DailyInput["review"]][]) => list.map(([ward, review], i) => ({ date: day(i + 1), ward, review }));
const full = (n: number) => Array.from({ length: n }, () => ["DONE", "DONE"] as [DailyInput["ward"], DailyInput["review"]]);
const total = (list: DailyInput[]) => dailyPoints(list, V).entries.reduce((a, e) => a + e.amount, 0);

describe("الالتزام اليوميّ", () => {
  it("أسبوعٌ كامل = 90، وأسبوعان = 180", () => {
    expect(total(days(...full(7)))).toBe(90);
    expect(total(days(...full(14)))).toBe(180);
    expect(dailyPoints(days(...full(4)), V).streak).toBe(4);
  });
  it("ما فات −5 لكلّ بند، وأيّ نقصٍ يصفّر المداومة", () => {
    const { entries, streak } = dailyPoints(days(...full(3), ["DONE", "MISSED"], ["MISSED", "DONE"], ["DONE", "DONE"]), V);
    expect(entries.reduce((a, e) => a + e.amount, 0)).toBe(30 + 0 + 0 + 10);
    expect(streak).toBe(1);
  });
  it("أوّل يومٍ بعد انقطاع نصف الدرجة لأعلى، وما بعده كامل", () => {
    const { entries } = dailyPoints(days(["DONE", "DONE"], ["MISSED", "MISSED"], ["DONE", "DONE"], ["DONE", "DONE"]), V);
    expect(entries.map((e) => [e.code, e.amount])).toEqual([["DONE", 5], ["DONE", 5], ["MISSED", -5], ["MISSED", -5], ["HALF", 3], ["HALF", 3], ["DONE", 5], ["DONE", 5]]);
  });
  it("المعذور لا كسب ولا خصم ولا يقطع المداومة", () => {
    const list = days(...full(3), ["EXCUSED", "NONE"], ...full(4));
    expect(total(list)).toBe(90);
  });
  it("المقضيّ يأخذ درجته دون خصم، ولا يعيد المداومة", () => {
    const { entries, streak } = dailyPoints(days(...full(3), ["MADE_UP", "MISSED"], ...full(4)), V);
    expect(entries.reduce((a, e) => a + e.amount, 0)).toBe(80);
    expect(streak).toBe(4);
  });
  it("لا يتجاوز يوماً لم يُحسم، والقيم من الإدارة", () => {
    expect(total(days(["DONE", "DONE"], ["WAIT", "MISSED"], ["DONE", "DONE"]))).toBe(10);
    expect(dailyPoints(days(...full(2)), { ...V, ward: 7, streakDays: 2, streakBonus: 1 }).entries.reduce((a, e) => a + e.amount, 0)).toBe(25);
  });
});

describe("اليوم القرآنيّ والحصاد", () => {
  it("10 أجزاء بأخطاء 20 و21 و100 و101", () => {
    expect([20, 21, 100, 101].map((e) => { const r = quranDayPoints(10, e, V); return [r.code, r.amount]; })).toEqual([["EXCELLENT", 500], ["PASS", 100], ["PASS", 100], ["FAIL", 0]]);
  });
  it("دون الجزء لا نقاط له", () => {
    expect(quranDayPoints(0.5, 0, V)).toMatchObject({ code: "SHORT", amount: 0 });
    expect(quranDayPoints(1, 0, V)).toMatchObject({ code: "EXCELLENT", amount: 500 });
  });
  it("الحزب والمرحلة، ولا شيء للفصليّ والطارئ والقرعة", () => {
    const of = (kind: string, rank: string) => hasadPoints(kind, rank, V)?.amount;
    expect([of("HIZB", "PASS"), of("HIZB", "EXCELLENT"), of("STAGE", "PASS"), of("STAGE", "EXCELLENT"), of("HIZB", "FAIL")]).toEqual([100, 200, 100, 500, 0]);
    expect(["SEASONAL", "EMERGENCY", "DRAW"].map((k) => hasadPoints(k, "EXCELLENT", V))).toEqual([null, null, null]);
  });
});
