import { describe, expect, it } from "vitest";

import { partitionRanking, pickBackground, rankingPages } from "@/lib/display-tv";

// ش٤: دوالّ العرض النقيّة — تقسيم المنصّة واختيار الخلفيّة.

describe("partitionRanking — منصّة تتويجٍ 2·1·3 ثمّ البقيّة", () => {
  const rank = (n: number) => Array.from({ length: n }, (_, i) => ({ rank: i + 1 }));

  it("ثمانية: المنصّة بترتيب العرض 2·1·3، ثمّ صفوف 4–8 كاملةً", () => {
    const { podium, rows } = partitionRanking(rank(8));
    expect(podium.map((x) => x.rank)).toEqual([2, 1, 3]);
    expect(rows.map((x) => x.rank)).toEqual([4, 5, 6, 7, 8]);
  });

  it("أكثر من عشرة: عشرةٌ في الأولى، ثمّ البقيّة صفحاتٍ بلا نقص", () => {
    const pages = rankingPages(rank(30));
    expect(pages.map((p) => p.length)).toEqual([10, 14, 6]);
    expect(pages.flat().map((x) => x.rank)).toEqual(rank(30).map((x) => x.rank));
    expect(rankingPages(rank(6))).toHaveLength(1);
  });

  it("أقلّ من ثلاثة: لا يكسر", () => {
    expect(partitionRanking(rank(1)).podium.map((x) => x.rank)).toEqual([1]);
    expect(partitionRanking(rank(2)).podium.map((x) => x.rank)).toEqual([2, 1]);
    expect(partitionRanking([]).podium).toEqual([]);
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
