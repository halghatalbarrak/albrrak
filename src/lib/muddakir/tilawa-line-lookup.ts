// §١٣ PR3 — بحث (سورة:آية) في خريطة أسطر المصحف بمقارنةٍ لغويّة.
// دالّةٌ نقيّة (بلا قاعدة بيانات)، تُستعمل من العميل والاختبارات على حدٍّ سواء.

export interface LineEntry {
  lineNo: number;
  startSurah: number;
  startAyah: number;
  endSurah: number;
  endAyah: number;
}

/** page → أسطر مرتّبة بالسطر */
export type TilawaLineMap = Record<number, LineEntry[]>;

/**
 * يُرجع الصفحة ورقم السطر لآيةٍ ما. يتحقّق بمقارنةٍ لغويّة (sura,ayah) تعمل
 * عبر حدود السور. إن احتلّت الآية سطرين متتاليين يُرجَع أوّلهما (الكلمة الأولى
 * للآية). يُرجع null إن لم تُوجد الآية في الخريطة.
 */
export function findLineForAyah(
  lineMap: TilawaLineMap,
  surah: number,
  ayah: number,
): { page: number; lineNo: number } | null {
  for (const pageStr of Object.keys(lineMap)) {
    const page = Number(pageStr);
    for (const line of lineMap[page]) {
      if (ayahInLine(surah, ayah, line)) return { page, lineNo: line.lineNo };
    }
  }
  return null;
}

function ayahInLine(surah: number, ayah: number, line: LineEntry): boolean {
  const startOk = surah > line.startSurah || (surah === line.startSurah && ayah >= line.startAyah);
  const endOk = surah < line.endSurah || (surah === line.endSurah && ayah <= line.endAyah);
  return startOk && endOk;
}
