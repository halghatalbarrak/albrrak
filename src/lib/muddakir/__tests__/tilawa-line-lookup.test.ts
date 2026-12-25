import { describe, expect, it } from "vitest";

import { findLineForAyah } from "../tilawa-line-lookup";
import type { TilawaLineMap } from "../tilawa-line-lookup";

// صفحة ٣٠٠ — الكهف (بيانات مطابقة لصفحة mushaf-lines.test.ts للتحقّق المتقاطع).
// أوّل سطر: ١٨:٥٤، آخر سطر: ١٨:٦١.
const MAP_P300: TilawaLineMap = {
  300: [
    { lineNo: 1,  startSurah: 18, startAyah: 54, endSurah: 18, endAyah: 54 },
    { lineNo: 2,  startSurah: 18, startAyah: 54, endSurah: 18, endAyah: 55 },
    { lineNo: 3,  startSurah: 18, startAyah: 55, endSurah: 18, endAyah: 55 },
    { lineNo: 4,  startSurah: 18, startAyah: 55, endSurah: 18, endAyah: 56 },
    { lineNo: 5,  startSurah: 18, startAyah: 56, endSurah: 18, endAyah: 56 },
    { lineNo: 6,  startSurah: 18, startAyah: 56, endSurah: 18, endAyah: 56 },
    { lineNo: 7,  startSurah: 18, startAyah: 57, endSurah: 18, endAyah: 57 },
    { lineNo: 14, startSurah: 18, startAyah: 60, endSurah: 18, endAyah: 61 },
    { lineNo: 15, startSurah: 18, startAyah: 61, endSurah: 18, endAyah: 61 },
  ],
};

describe("findLineForAyah — أوّل سطر وآخره", () => {
  it("أوّل سطر في الصفحة (18:54) → سطر 1", () => {
    expect(findLineForAyah(MAP_P300, 18, 54)).toEqual({ page: 300, lineNo: 1 });
  });

  it("آخر آية في الصفحة (18:61) تمتدّ على 14–15 → أوّل سطريها (14)", () => {
    expect(findLineForAyah(MAP_P300, 18, 61)).toEqual({ page: 300, lineNo: 14 });
  });

  it("آية في وسط الصفحة (18:57) → سطر 7", () => {
    expect(findLineForAyah(MAP_P300, 18, 57)).toEqual({ page: 300, lineNo: 7 });
  });

  it("آية تمتدّ على سطرين (18:56) → أوّل سطر يحتويها (سطر 4)", () => {
    // السطر ٤ ينتهي بـ١٨:٥٦ والسطر ٥ يبدأ بـ١٨:٥٦ — يُرجَع الأوّل.
    expect(findLineForAyah(MAP_P300, 18, 56)).toEqual({ page: 300, lineNo: 4 });
  });

  it("آية غير موجودة في الخريطة → null", () => {
    expect(findLineForAyah(MAP_P300, 1, 1)).toBeNull();
  });

  it("خريطة فارغة → null", () => {
    expect(findLineForAyah({}, 18, 54)).toBeNull();
  });

  it("صفحتان في الخريطة — يُرجَع الصفحة الصحيحة", () => {
    const twoPage: TilawaLineMap = {
      100: [{ lineNo: 1, startSurah: 10, startAyah: 1, endSurah: 10, endAyah: 2 }],
      101: [{ lineNo: 1, startSurah: 10, startAyah: 3, endSurah: 10, endAyah: 4 }],
    };
    expect(findLineForAyah(twoPage, 10, 3)).toEqual({ page: 101, lineNo: 1 });
    expect(findLineForAyah(twoPage, 10, 1)).toEqual({ page: 100, lineNo: 1 });
  });
});
