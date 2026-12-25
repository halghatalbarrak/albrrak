import { describe, expect, it } from "vitest";

import { PAGE_SEC, pickBackground, racePage, rankingPage, stepAt, stepsOf } from "@/lib/display-tv";

// ش٤: دوالّ العرض النقيّة — تقسيم المنصّة واختيار الخلفيّة.

const rank = (n: number) => Array.from({ length: n }, (_, i) => ({ rank: i + 1 }));
const ranks = (rows: { rank: number }[]) => rows.map((x) => x.rank);

describe("الترتيب — منصّةٌ ثابتة 2·1·3، وصفحات البقيّة", () => {
  it("المنصّة نفسها في كلّ صفحة، والبقيّة كلّهم بلا نقصٍ ولا تكرار", () => {
    for (const n of [4, 10, 11, 35, 80]) {
      const { pages } = rankingPage(rank(n), 0);
      const all = Array.from({ length: pages }, (_, p) => rankingPage(rank(n), p));
      for (const x of all) expect(ranks(x.podium)).toEqual([2, 1, 3]);
      expect(all.flatMap((x) => ranks(x.rows))).toEqual(ranks(rank(n)).slice(3));
    }
    expect(rankingPage(rank(35), 0).pages).toBe(5);
  });
  it("أقلّ من ثلاثة: المنصّة بعددهم وبلا قائمة", () => {
    expect(rankingPage(rank(1), 0)).toEqual({ podium: rank(1), rows: [], pages: 1 });
    expect(ranks(rankingPage(rank(2), 0).podium)).toEqual([2, 1]);
    expect(rankingPage([], 0).podium).toEqual([]);
  });
});

describe("دورة الشاشة", () => {
  const items = [{ durationSec: 20, ranking: rank(24) }, { durationSec: 20, circles: rank(9) }, { durationSec: 20, ranking: rank(5) }];
  const steps = stepsOf(items);
  it("كلّ صفحةٍ 8 ثوانٍ، وما له صفحةٌ واحدة بمدّته", () => {
    expect(steps.map((x) => [x.idx, x.page, x.ms / 1000])).toEqual([[0, 0, PAGE_SEC], [0, 1, PAGE_SEC], [0, 2, PAGE_SEC], [1, 0, PAGE_SEC], [1, 1, PAGE_SEC], [2, 0, 20]]);
    expect(racePage(rank(9), 1).rows).toEqual([{ rank: 9 }]);
  });
  it("الموضع من الساعة: يتبدّل عند الحدّ تماماً ويعود من أوّله", () => {
    expect(stepAt(steps, 7_999)).toEqual({ at: 0, inMs: 7_999, leftMs: 1 });
    expect(stepAt(steps, 8_000)).toEqual({ at: 1, inMs: 0, leftMs: 8_000 });
    expect(stepAt(steps, 60_000 + 1_000)).toEqual({ at: 0, inMs: 1_000, leftMs: 7_000 });
    expect(stepAt([], 5).leftMs).toBe(Infinity);
  });
});

describe("pickBackground — المرفوعة أو الافتراضيّة، والفيديو منفصل", () => {
  it("بلا خلفيّةٍ ⟵ الافتراضيّة", () => {
    expect(pickBackground(null)).toEqual({ image: "/brand/display-home-bg.webp", video: null });
  });
  it("صورةٌ مرفوعة تُستعمل بدل الافتراضيّة", () => {
    expect(pickBackground({ url: "https://x/bg.webp", type: "IMAGE" })).toEqual({ image: "https://x/bg.webp", video: null });
  });
  it("فيديو ⟵ عنصر video لا صورة", () => {
    expect(pickBackground({ url: "https://x/bg.mp4", type: "VIDEO" })).toEqual({ image: null, video: "https://x/bg.mp4" });
  });
});
