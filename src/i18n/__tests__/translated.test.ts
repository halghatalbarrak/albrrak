import { describe, expect, it } from "vitest";
import * as ar from "../ar";
import * as en from "../en";
import * as ru from "../ru";

/** كلّ نطاقٍ مترجَم. «data» قيمُ القاعدة: مفتاحها نصّها العربيّ، وله فحصه أدناه. */
const DOMAINS = (Object.keys(ar) as (keyof typeof ar)[]).filter((d) => d !== "data");
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each(DOMAINS)("نطاق %s بثلاث لغات", (domain) => {
  const source = ar[domain] as unknown as Record<string, string>;
  it.each([["en", en], ["ru", ru]] as const)("%s: كلّ مفتاحٍ مترجَم، بالمتغيّرات نفسها، بلا حرفٍ عربيّ", (_l, dicts) => {
    const dict = dicts[domain] as unknown as Record<string, string>;
    for (const k of Object.keys(source)) {
      expect(dict[k], k).toBeTruthy();
      expect(dict[k], k).not.toMatch(/[\u0600-\u06FF]/);
      expect(vars(dict[k]), k).toEqual(vars(source[k]));
    }
  });
});

it("قيم القاعدة: المفاتيح نفسها باللغتين، بلا حرفٍ عربيّ في الترجمة", () => {
  expect(Object.keys(ru.data).sort()).toEqual(Object.keys(en.data).sort());
  for (const [k, v] of [...Object.entries(en.data), ...Object.entries(ru.data)]) {
    expect(v, k).toBeTruthy();
    expect(v, k).not.toMatch(/[\u0600-\u06FF]/);
    expect(vars(v), k).toEqual(vars(k));
  }
});
