import { describe, expect, it } from "vitest";

import { reportsAr } from "../ar/reports";
import { reportsEn } from "../en/reports";
import { reportsRu } from "../ru/reports";
import { levelNote, MASTERY_LEVELS } from "../mastery";

const OF = { ar: reportsAr, en: reportsEn, ru: reportsRu };
const notes = (locale: "ar" | "en" | "ru", excellent: number, pass: number) => MASTERY_LEVELS.map((l) => levelNote(l, { excellent, pass }, (k) => OF[locale][k], locale));

describe("شرح المستويات", () => {
  it("بنصّ قرار المدير، وبالأرقام الإنجليزيّة", () => {
    expect(notes("ar", 2, 10)).toEqual(["خطآن فأقل في الجزء", "أكثر من خطأين إلى 10 في الجزء", "أكثر من 10 أخطاء في الجزء"]);
    expect(OF.ar.fail).toBe("غير متقن");
  });
  it("بالحدود المضبوطة لا بأرقامٍ ثابتة", () => {
    expect(notes("ar", 3, 12)).toEqual(["3 أخطاء فأقل في الجزء", "أكثر من 3 أخطاء إلى 12 في الجزء", "أكثر من 12 خطأً في الجزء"]);
  });
  it("بالإنجليزية والروسية", () => {
    expect(notes("en", 2, 10)).toEqual(["2 mistakes or fewer per juz", "more than 2 and up to 10 mistakes per juz", "more than 10 mistakes per juz"]);
    expect(notes("ru", 2, 10)).toEqual(["не более 2 ошибок на джуз", "более 2 и до 10 ошибок на джуз", "более 10 ошибок на джуз"]);
  });
});
