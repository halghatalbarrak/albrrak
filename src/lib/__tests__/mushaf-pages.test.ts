import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { inRange, parsePos, toggleMark, type MushafMarkAt } from "../mushaf/marks";
import { PAGE_COUNT, pageOf, pageStart } from "../mushaf/pages";

const sql = readFileSync("prisma/migrations/19_mushaf_faces_1441/migration.sql", "utf8");
const FACES = [...sql.matchAll(/\((\d+),(\d+),(\d+),(\d+),(\d+)\)/g)].map((m) => m.slice(1).map(Number));

describe("صفحات المصحف ⟷ جدول الأوجه", () => {
  it("أوّل آيةٍ وآخر آيةٍ في كلّ صفحةٍ من الـ604 كما في الجدول", () => {
    expect(FACES).toHaveLength(PAGE_COUNT);
    for (const [page, fs, fa, ts, ta] of FACES) {
      expect(pageStart(page!), `${page}`).toEqual({ surah: fs, ayah: fa });
      expect(pageOf(fs!, fa!), `${page}`).toBe(page);
      expect(pageOf(ts!, ta!), `${page}`).toBe(page);
    }
  });
});

describe("علامات المصحف", () => {
  const pos = { surah: 2, ayah: 5, word: 3 };
  it("الضغطة تضيف، ومثلها تزيل، والنوع الآخر يبدّل", () => {
    const one = toggleMark([], pos, "ERROR");
    expect(one).toEqual({ marks: [{ ...pos, kind: "ERROR" }], now: "ERROR" });
    expect(toggleMark(one.marks, pos, "ERROR")).toEqual({ marks: [], now: null });
    expect(toggleMark(one.marks, pos, "HESITATION")).toEqual({ marks: [{ ...pos, kind: "HESITATION" }], now: "HESITATION" });
  });
  it("الآية كلّها موضعٌ غير كلمتها", () => {
    const marks: MushafMarkAt[] = [{ ...pos, kind: "ERROR" }];
    expect(toggleMark(marks, { ...pos, word: 0 }, "ERROR").marks).toHaveLength(2);
  });
  it("المقطع بين سورتين", () => {
    const r = { fromSurah: 112, fromAyah: 2, toSurah: 114, toAyah: 3 };
    expect([[112, 1], [112, 2], [113, 5], [114, 3], [114, 4]].map(([surah, ayah]) => inRange({ surah: surah!, ayah: ayah! }, r))).toEqual([false, true, true, true, false]);
  });
  it("النصّ المنقول: يُقرأ الصحيح وحده", () => {
    expect(parsePos("2:255:3")).toEqual({ surah: 2, ayah: 255, word: 3 });
    for (const bad of [null, "", "2:255", "a:1:2", "2:255:3 "]) expect(parsePos(bad)).toBeNull();
  });
});
