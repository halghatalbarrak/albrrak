import { describe, expect, it } from "vitest";
import { adminHomeAr, type AdminHomeKey } from "../ar/admin-home";
import { adminHomeEn } from "../en/admin-home";
import { adminHomeRu } from "../ru/admin-home";

const keys = Object.keys(adminHomeAr) as AdminHomeKey[];
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("نصوص رئيسيّة الإدارة بثلاث لغات", () => {
  it.each([["en", adminHomeEn], ["ru", adminHomeRu]] as const)("%s: كلّ مفتاحٍ مترجَم، بالمتغيّرات نفسها، بلا حرفٍ عربيّ", (_l, dict) => {
    for (const k of keys) {
      expect(dict[k], k).toBeTruthy();
      expect(dict[k], k).not.toMatch(/[\u0600-\u06FF]/);
      expect(vars(dict[k]), k).toEqual(vars(adminHomeAr[k]));
    }
  });
});
