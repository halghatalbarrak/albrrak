import { describe, expect, it } from "vitest";

import { SURAH_AYAH_COUNTS } from "@/server/quran-ordinal";
import { DEFAULT_HASAD_SETTINGS as S, rateFace, worstRating } from "../hasad-rating";
import { maraqiKey, maraqiKeySpan, pointOfKey, previousPoint } from "../maraqi-order";

const c = (WORD = 0, LETTER = 0, FORGOTTEN_AYAH = 0, HESITATION = 0) => ({ WORD, LETTER, FORGOTTEN_AYAH, HESITATION });
const ayahs = (s: number) => SURAH_AYAH_COUNTS[s];

describe("تقدير الوجه (§١٤)", () => {
  it("الأوزان والعتبات الافتراضيّة على الحدود", () => {
    expect([c(), c(1), c(1, 0, 0, 1), c(1, 0, 1), c(3, 0, 0, 1), c(1, 0, 2), c(5, 0, 0, 1)].map((x) => rateFace(x, S))).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });
  it("الإجماليّ = أدنى تقدير وجه", () => {
    expect(worstRating([0, 2, 1])).toBe(2);
    expect(worstRating([])).toBe(0);
  });
});

describe("مدى الحزب بترتيب الحفظ", () => {
  it("حزبٌ يقطع سورةً: يبدأ بأعلى سوره وينتهي بأدناها", () => {
    // الحزب ٤٩: فصلت ٤٧ ← الزخرف ٢٣.
    const span = maraqiKeySpan({ fromSurah: 41, fromAyah: 47, toSurah: 43, toAyah: 23 }, ayahs);
    expect(pointOfKey(span.first)).toEqual({ surah: 43, ayah: 1 });
    expect(pointOfKey(span.last)).toEqual({ surah: 41, ayah: 54 });
  });
  it("الفاتحة لا تكون بداية الحزب الأوّل", () => {
    expect(maraqiKeySpan({ fromSurah: 1, fromAyah: 1, toSurah: 2, toAyah: 74 }, ayahs)).toEqual({ first: maraqiKey(2, 1), last: maraqiKey(2, 74) });
  });
  it("الموضع السابق: آيةٌ، ثمّ سورةٌ، ثمّ لا شيء", () => {
    expect(previousPoint({ surah: 78, ayah: 5 }, ayahs)).toEqual({ surah: 78, ayah: 4 });
    expect(previousPoint({ surah: 78, ayah: 1 }, ayahs)).toEqual({ surah: 79, ayah: 46 });
    expect(previousPoint({ surah: 114, ayah: 1 }, ayahs)).toEqual({ surah: 1, ayah: 7 });
    expect(previousPoint({ surah: 1, ayah: 1 }, ayahs)).toBeNull();
  });
});
