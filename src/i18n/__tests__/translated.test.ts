import { describe, expect, it } from "vitest";
import * as ar from "../ar";
import * as en from "../en";
import * as ru from "../ru";

/** النطاقات المترجَمة كاملةً. أضف النطاق هنا حين يُترجَم. */
const DOMAINS = ["adminHome", "attendance", "attendanceLock", "studentNew", "studentsList", "circlesList", "usersList", "lists", "unified", "khatm", "holidays", "loginLinks", "substitutes", "journey", "mushaf", "kid", "followUp", "circlePeriod", "gamification", "economy"] as const;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each(DOMAINS)("نطاق %s بثلاث لغات", (domain) => {
  const source = ar[domain] as Record<string, string>;
  it.each([["en", en], ["ru", ru]] as const)("%s: كلّ مفتاحٍ مترجَم، بالمتغيّرات نفسها، بلا حرفٍ عربيّ", (_l, dicts) => {
    const dict = dicts[domain] as Record<string, string>;
    for (const k of Object.keys(source)) {
      expect(dict[k], k).toBeTruthy();
      expect(dict[k], k).not.toMatch(/[\u0600-\u06FF]/);
      expect(vars(dict[k]), k).toEqual(vars(source[k]));
    }
  });
});
