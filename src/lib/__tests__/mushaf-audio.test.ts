import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { audioUrl, ayahAfter, ayahBefore, DEFAULT_OPTIONS, following, readOptions, RECITERS, type PlayPoint } from "../mushaf/audio";

const RANGE = { fromSurah: 113, fromAyah: 4, toSurah: 114, toAyah: 1 };
/** ما يُقرأ بالترتيب، إلى أن ينتهي أو يبلغ الحدّ. */
function heard(ayahRepeat: number, rangeRepeat: number, max = 50): string[] {
  const out: string[] = [];
  let p: PlayPoint | null = { at: { surah: 113, ayah: 4 }, said: 0, rounds: 0 };
  while (p && out.length < max) { out.push(`${p.at.surah}:${p.at.ayah}`); p = following(p, RANGE, { ayahRepeat, rangeRepeat }); }
  return out;
}

describe("تتابع القراءة", () => {
  it("مرّةً: من آيةٍ إلى آيةٍ ولو في سورةٍ بعدها، ثمّ يقف", () => expect(heard(1, 1)).toEqual(["113:4", "113:5", "114:1"]));
  it("تكرار الآية ثمّ التي بعدها", () => expect(heard(3, 1)).toEqual(["113:4", "113:4", "113:4", "113:5", "113:5", "113:5", "114:1", "114:1", "114:1"]));
  it("تكرار المقطع كلّه", () => expect(heard(1, 3)).toHaveLength(9));
  it("المستمرّ لا يقف", () => {
    expect(new Set(heard(0, 1))).toEqual(new Set(["113:4"]));
    expect(heard(1, 0)).toHaveLength(50);
  });
  it("ما قبل الآية وما بعدها عند حدود السور والمصحف", () => {
    expect([ayahAfter({ surah: 1, ayah: 7 }), ayahBefore({ surah: 2, ayah: 1 }), ayahAfter({ surah: 114, ayah: 6 }), ayahBefore({ surah: 1, ayah: 1 })])
      .toEqual([{ surah: 2, ayah: 1 }, { surah: 1, ayah: 7 }, null, null]);
  });
});

describe("القرّاء والإعدادات", () => {
  it("المنشاوي والحصري بالمعلّم والمرتّل، ولكلٍّ اسمٌ بثلاث لغات", () => {
    expect(RECITERS.map((r) => r.id)).toEqual(expect.arrayContaining(["minshawi-teacher", "minshawi", "husary-teacher", "husary"]));
    expect(new Set(RECITERS.map((r) => r.dir)).size).toBe(RECITERS.length);
    for (const r of RECITERS) expect(`${r.en}${r.ru}`).not.toMatch(/[\u0600-\u06FF]/);
  });
  it("الرابط بالسورة والآية من ثلاث خانات، ومصدره مسموحٌ في سياسة الأمان", () => {
    const url = audioUrl("husary", { surah: 2, ayah: 7 });
    expect(url).toMatch(/\/Husary_128kbps\/002007\.mp3$/);
    const csp = readFileSync("vercel.json", "utf8");
    expect(csp).toMatch(new RegExp(`media-src [^;]*${new URL(url).origin}`));
  });
  it("المحفوظ يُستعاد، والتالف وما لا يصلح يُهمل", () => {
    const mine = { reciter: "husary", ayahRepeat: 5, rangeRepeat: 0, gap: "same" as const };
    expect(readOptions(JSON.stringify(mine))).toEqual(mine);
    for (const bad of [null, "{", "null", '{"reciter":"x","ayahRepeat":4,"gap":7}']) expect(readOptions(bad)).toEqual(DEFAULT_OPTIONS);
  });
});
