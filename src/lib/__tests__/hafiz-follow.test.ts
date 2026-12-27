import { describe, expect, it } from "vitest";
import { commitment, hijriMonths, levelOf, marksOf, standing, streakOf, weekKinds } from "../hafiz-follow";

describe("متابعة الحفّاظ: الحساب", () => {
  it("المعذور وما لم يُحسم وما قبل التحاقه خارج الحساب", () => {
    expect(commitment("WDDPNE--")).toEqual({ done: 2, total: 4, pct: 50 });
    expect(commitment("WEE--")).toEqual({ done: 0, total: 0, pct: null });
  });

  it("80 فأكثر منتظم، و50 إلى 79 متذبذب، ودونها منقطع", () => {
    const at = (done: number, of: number) => levelOf("D".repeat(done) + "N".repeat(of - done));
    expect([at(8, 10), at(79, 100), at(5, 10), at(49, 100), at(0, 10)]).toEqual(["regular", "wavering", "wavering", "cut", "cut"]);
  });

  it("من لا تكفي أيّامه «جديد»، ومن أكثر مدّته عذرٌ «معذور»، ولا يُصنّفان", () => {
    expect(levelOf("WNNNNNN" + "-".repeat(23))).toBe("new");
    expect(levelOf("NNNNNNN" + "-".repeat(23))).toBe("cut");
    expect(levelOf("E".repeat(28) + "DD")).toBe("excused");
  });

  it("مربّع الأسبوع بنسبة أيّامه", () => {
    expect(weekKinds("WDDDDDD" + "DDDNNNN" + "DDDDPPP" + "EEEEEEE" + "-------")).toEqual(["done", "none", "partial", "excused", "out"]);
  });

  it("المتتالية لا يقطعها عذرٌ ولا يومٌ لم يُحسم", () => {
    expect(streakOf("WDDEDN")).toBe(3);
    expect(streakOf("WPDD")).toBe(0);
  });

  it("سطر الحال", () => {
    expect(standing("WNPNENND")).toEqual({ kind: "cut", days: 5 });
    expect(standing("W" + "D".repeat(12) + "N")).toEqual({ kind: "streak", days: 12 });
    expect(standing("DDN")).toEqual({ kind: "last", days: 0 });
    expect(standing("WDN")).toEqual({ kind: "last", days: 1 });
    expect(standing("W-")).toEqual({ kind: "never" });
  });

  it("أشهرٌ هجريّة كاملة من الجاري إلى شهر التحاقه، وما لم يأتِ «خارج»", () => {
    const months = hijriMonths("2026-12-27", "2026-11-20"); // 18 رجب 1448
    expect(months.map((m) => m[0])).toEqual(["2026-12-10", "2026-11-11"]);
    expect(months[0]).toContain("2026-12-27");
    expect(marksOf("WDN", "2026-12-27", ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"])).toBe("-NDW-");
  });
});
