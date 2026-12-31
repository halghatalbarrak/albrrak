import { describe, expect, it } from "vitest";

import { DEFAULT_POINTS, weekTotal } from "@/lib/points";
import { isSignature, strokePath } from "@/lib/signature";

describe("التوقيع", () => {
  it("الفارغ والنقطة والخطّ القصير والخارج عن المساحة لا يُقبل", () => {
    for (const v of [null, [], [[]], [[1]], [[10, 10]], [[10, 10, 60, 10]], [[0, 0, 1001, 0]], [[0, 0, 0, 401]], [[0.5, 0, 500, 0]]]) expect(isSignature(v)).toBe(false);
    expect(isSignature([[10, 10, 400, 200]])).toBe(true);
    expect(strokePath([1, 2, 3, 4])).toBe("M1 2 L3 4");
  });
});

describe("نقاط أسبوعٍ كامل", () => {
  it("90 بالقيم الافتراضيّة، وتتبع ما ضبطته الإدارة", () => {
    expect(weekTotal(DEFAULT_POINTS)).toBe(90);
    expect(weekTotal({ ...DEFAULT_POINTS, ward: 10 })).toBe(125);
    expect(weekTotal({ ...DEFAULT_POINTS, streakDays: 10 })).toBe(70);
  });
});
