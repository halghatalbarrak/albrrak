import { describe, expect, it } from "vitest";

import { hasadAr } from "../ar/hasad";
import { hasadEn } from "../en/hasad";
import { hasadRu } from "../ru/hasad";

const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe("قاموس الحصاد", () => {
  it("اللغات الثلاث بالمفاتيح والمتغيّرات نفسها، بلا نصٍّ عربيّ في الترجمة", () => {
    for (const dict of [hasadEn, hasadRu]) {
      expect(Object.keys(dict)).toEqual(Object.keys(hasadAr));
      for (const [k, v] of Object.entries(dict)) {
        expect(vars(v), k).toEqual(vars(hasadAr[k as keyof typeof hasadAr]));
        expect(v, k).not.toMatch(/[\u0600-\u06FF]/);
      }
    }
  });
});
