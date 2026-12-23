// ترتيب حفظ مراقي — مفتاحٌ نقيٌّ (بلا خادم)، يصلح للعميل والخادم.
// الفاتحة (١) أوّلاً، ثمّ الناس (١١٤) نزولاً حتى البقرة (٢).

/** ترتيب حفظ مراقي: الفاتحة ثمّ الناس (١١٤) نزولاً حتى البقرة (٢). */
export const MARAQI_SURAH_ORDER: number[] = [1, ...Array.from({ length: 113 }, (_, i) => 114 - i)];

const ORDER_INDEX = new Map(MARAQI_SURAH_ORDER.map((s, i) => [s, i]));

/** مفتاح ترتيبٍ بترتيب حفظ مراقي: موضع السورة (تنازليّ) ثمّ الآية (تصاعديّ). */
export function maraqiKey(surah: number, ayah: number): number {
  return (ORDER_INDEX.get(surah) ?? 999) * 100_000 + ayah;
}

export interface AyahPoint { surah: number; ayah: number }

/** الموضع من مفتاحه. */
export const pointOfKey = (key: number): AyahPoint => ({ surah: MARAQI_SURAH_ORDER[Math.floor(key / 100_000)], ayah: key % 100_000 });

/**
 * أوّل مفتاحٍ وآخر مفتاحٍ في مدىً مكتوبٍ بترتيب المصحف (كالحزب)، بترتيب حفظ مراقي.
 * الفاتحة تُحفظ أوّل البرنامج، فلا تكون بدايةً لحزبٍ يمتدّ بعدها إلى البقرة.
 */
export function maraqiKeySpan(
  r: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number },
  ayahCount: (surah: number) => number,
): { first: number; last: number } {
  let first = Infinity, last = -Infinity;
  for (let s = r.fromSurah; s <= r.toSurah; s++) {
    if (s > 1 || r.toSurah === 1) first = Math.min(first, maraqiKey(s, s === r.fromSurah ? r.fromAyah : 1));
    last = Math.max(last, maraqiKey(s, s === r.toSurah ? r.toAyah : ayahCount(s)));
  }
  return { first, last };
}

/** الموضع السابق مباشرةً بترتيب الحفظ، أو null لأوّل البرنامج. */
export function previousPoint(p: AyahPoint, ayahCount: (surah: number) => number): AyahPoint | null {
  if (p.ayah > 1) return { surah: p.surah, ayah: p.ayah - 1 };
  const i = ORDER_INDEX.get(p.surah) ?? 0;
  if (i === 0) return null;
  const surah = MARAQI_SURAH_ORDER[i - 1];
  return { surah, ayah: ayahCount(surah) };
}
