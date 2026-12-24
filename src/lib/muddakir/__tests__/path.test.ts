import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { juzBoundsFromHizb } from "../juz-from-hizb";
import { deriveStages, memorizationOrder, type MushafFaceData } from "../mushaf-faces";
import { dayPortion, pagesOf, remainingFaces, sharedFaces, stagesFrom, toRanges, type FaceRange } from "../path";

// مسار الحافظ على المصحف الحقيقيّ: المحفوظ مجموعةُ أوجهٍ، والباقي بترتيب مجيئه.
const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), f), "utf8"));
const FACES = (read("mushaf_faces.json") as MushafFaceData[]).sort((a, b) => a.page - b.page);
const STAGES = deriveStages(FACES, 5, juzBoundsFromHizb(read("hizb_boundaries.json")));
const set = (...r: FaceRange[]) => new Set(pagesOf(r));
const left = (done: Set<number>, nas: boolean, start: number | null) => toRanges(remainingFaces(STAGES, nas, done, start));

// ق–الناس، ثمّ الأحقاف ٦ إلى الوجه الثاني من محمد. بقي باقي محمد والفتح والحجرات.
const REAL = set([503, 508], [518, 604]);

describe("ترتيب الباقي", () => {
  it("الحالة الحقيقيّة: باقي محمد والفتح والحجرات، ثمّ الخامسة من أوّلها", () => {
    expect(left(REAL, true, 509).slice(0, 2)).toEqual([[509, 517], [402, 502]]);
    expect(stagesFrom(STAGES, true, REAL, 509)).toEqual([6, 5, 4, 3, 2, 1]);
  });
  it("من وسط الفجوة: إلى آخرها، ثمّ أوّلها، ثمّ المرحلة التالية", () => {
    expect(left(REAL, true, 513).slice(0, 3)).toEqual([[513, 517], [509, 512], [402, 502]]);
  });
  it("مرحلةٌ سابقة بقي فيها ناقص تأتي آخراً، والمكتملة لا تعود", () => {
    const done = set([503, 508], [518, 604], [302, 401]);
    expect(left(done, true, 402)).toEqual([[402, 502], [202, 301], [102, 201], [1, 101], [509, 517]]);
    expect(stagesFrom(STAGES, true, done, 402)).toEqual([5, 4, 3, 2, 1, 6]);
    expect(stagesFrom(STAGES, true, set([503, 604]), 402)).toEqual([5, 4, 3, 2, 1]);
  });
  it("بلا بدايةٍ مختارة: المتّصل كما كان في الاتجاهين", () => {
    for (const nas of [false, true]) {
      const order = memorizationOrder(STAGES, nas);
      for (const n of [0, 1, 101, 102, 300, 603, 604]) expect(remainingFaces(STAGES, nas, new Set(order.slice(0, n)), null)).toEqual(order.slice(n));
    }
  });
});

describe("الحصّة والأوجه المشتركة", () => {
  it("أوجهٌ متتالية في المصحف: لا تعبر فجوة", () => {
    const r = remainingFaces(STAGES, true, REAL, 509);
    expect(dayPortion(r, 3)).toEqual([509, 510, 511]);
    expect(dayPortion(r, 3, 7)).toEqual([516, 517]);
    expect(dayPortion([], 3)).toEqual([]);
  });
  it("٥٠٢ مشتركٌ بين الجاثية والأحقاف: يُسأل عنه على حدّ المحفوظ، لا داخله ولا خارجه", () => {
    expect(sharedFaces(FACES, set([503, 508], [518, 604]))).toEqual([502]);
    expect(sharedFaces(FACES, set([502, 508], [518, 604]))).toEqual([502]);
    expect(sharedFaces(FACES, set([400, 508]))).not.toContain(502);
    expect(sharedFaces(FACES, set([518, 604]))).toEqual([]);
  });
});
