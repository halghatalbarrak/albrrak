import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { maraqiKey } from "@/lib/maraqi-order";
import { buildScope, gradeScope, hizbCountOf, sessionEnds, sessionsForHizbCount, stepOfAyah, type Bounds, type HizbBounds } from "../hasad-scope";
import { SURAH_AYAH_COUNTS } from "../quran-ordinal";

const json = <T>(f: string) => JSON.parse(readFileSync(path.join(process.cwd(), f), "utf8")) as T;
const faces = json<(Bounds & { page: number })[]>("mushaf_faces.json");
const hizbs = json<{ hizb: number; startSurahNum: number; startAyah: number; endSurahNum: number; endAyah: number }[]>("hizb_boundaries.json")
  .map((h): HizbBounds => ({ id: `h${h.hizb}`, hizb: h.hizb, label: "", fromSurah: h.startSurahNum, fromAyah: h.startAyah, toSurah: h.endSurahNum, toAyah: h.endAyah }));
const scope = (surah: number, ayah: number, outOfOrder: Bounds[] = []) => buildScope({ upToKey: maraqiKey(surah, ayah), outOfOrder, faces, hizbs });
const order = (steps: ReturnType<typeof scope>) => [...new Set(steps.flatMap((s) => s.parts.map((p) => p.surah)))];
const total = (steps: ReturnType<typeof scope>) => steps.flatMap((s) => s.parts).reduce((n, p) => n + p.to - p.from + 1, 0);

describe("نطاق الحصاد (الحكم ١٠)", () => {
  it("من وقف وسط سورةٍ ووسط حزب: الفاتحة، ثمّ الناس، ثمّ بترتيب الحفظ إلى موضعه لا بعده", () => {
    const steps = scope(67, 15);
    expect(order(steps)).toEqual([1, ...Array.from({ length: 48 }, (_, i) => 114 - i)]);
    expect(steps.at(-1)!.parts.at(-1)).toMatchObject({ surah: 67, to: 15 });
    const full = [1, ...Array.from({ length: 47 }, (_, i) => 114 - i)].reduce((n, s) => n + SURAH_AYAH_COUNTS[s]!, 0);
    expect(total(steps)).toBe(full + 15); // كلّ آيةٍ مرّةً واحدة
    expect(hizbCountOf(steps)).toBe(4);
    expect(stepOfAyah(steps, 67, 16)).toBe(-1);
  });

  it("كلّ وجهٍ بصفحته، والآيات في الوجه متتابعة", () => {
    for (const s of scope(72, 28)) for (const p of s.parts) {
      expect(p.from).toBeLessThanOrEqual(p.to);
      const f = faces.find((x) => x.page === s.page)!;
      const inFace = (ayah: number) => (p.surah > f.fromSurah || (p.surah === f.fromSurah && ayah >= f.fromAyah)) && (p.surah < f.toSurah || (p.surah === f.toSurah && ayah <= f.toAyah));
      expect(inFace(p.from) && inFace(p.to)).toBe(true);
    }
  });

  it("ما حُفظ خارج الترتيب يُسمَع بعد موضعه، ولا يتكرّر ما في الترتيب", () => {
    const steps = scope(114, 6, [{ fromSurah: 36, fromAyah: 1, toSurah: 36, toAyah: 83 }, { fromSurah: 114, fromAyah: 1, toSurah: 114, toAyah: 6 }]);
    expect(order(steps)).toEqual([1, 114, 36]);
    expect(total(steps)).toBe(7 + 6 + 83);
  });

  it("الجلسات: حتى 20 حزباً جلسة، و21–40 جلستان، وأكثر ثلاث؛ والقرآن كلّه ستّون حزباً", () => {
    expect([1, 20, 21, 40, 41, 60].map(sessionsForHizbCount)).toEqual([1, 1, 2, 2, 3, 3]);
    const all = scope(2, 286);
    expect(hizbCountOf(all)).toBe(60);
    expect(total(all)).toBe(6236);
    expect(sessionEnds(10, 3)).toEqual([3, 6, 9]);
  });

  it("المرتبة لكلّ حزبٍ وحده: خمسةٌ في كلّ حزبٍ اجتياز، وستّةٌ في حزبٍ رسوبٌ كلّه، وثلاثة تردّداتٍ في وجهٍ خطأ", () => {
    const steps = scope(78, 40);
    const [a, b] = [steps.findIndex((s) => s.group === 60), steps.findIndex((s) => s.group === 59)];
    const err = (step: number, n: number) => Array.from({ length: n }, () => ({ step, errorType: "WORD" as const, surah: steps[step]!.parts[0]!.surah, ayah: steps[step]!.parts[0]!.from }));
    expect(gradeScope(steps, { errors: [...err(a, 5), ...err(b, 5)], hesitations: [] }).rank).toBe("PASS");
    expect(gradeScope(steps, { errors: err(b, 6), hesitations: [] }).rank).toBe("FAIL");
    expect(gradeScope(steps, { errors: [], hesitations: [{ step: a }, { step: a }, { step: b }] })).toMatchObject({ rank: "EXCELLENT", totalErrors: 0 });
    expect(gradeScope(steps, { errors: [], hesitations: [{ step: a }, { step: a }, { step: a }] })).toMatchObject({ rank: "EXCELLENT", totalErrors: 1 });
  });
});
