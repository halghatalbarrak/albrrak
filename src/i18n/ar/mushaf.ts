// نصوص شاشة المصحف ومواضع الأخطاء.

export const mushafAr = {
  title: "المصحف",
  prevFace: "الوجه السابق",
  nextFace: "الوجه التالي",
  surah: "سورة {name}",
  where: "صفحة {page} · الجزء {juz}",
  faceNo: "صفحة {n}",
  loadFailed: "تعذّر تحميل الصفحة. تحقّق من الاتصال.",
  retry: "إعادة المحاولة",
  goTo: "الانتقال إلى",
  pickSurah: "السورة",
  pickJuz: "الجزء",
  kindERROR: "خطأ",
  kindHESITATION: "تردد",
  howToMark: "اضغط الكلمة لتظليلها، أو رقم الآية لتظليل الآية كلها. وضغطة ثانية تزيل.",
  saveFailed: "لم تُحفظ العلامة. تحقّق من الاتصال ثم أعد الضغط.",
  outside: "الموضع خارج المقطع المطلوب.",
  spotsTitle: "مواضع الأخطاء",
  mySpots: "مواضع أخطائي",
  spotsNone: "لا مواضع أخطاء مسجّلة.",
  wordOf: "{surah} · الآية {ayah} · الكلمة {word}",
  ayahOf: "{surah} · الآية {ayah}",
  spotPage: "صفحة {n}",
  spotTimes: "تكرر {n} مرات",
  spotOpen: "افتح الموضع",
  reviewIt: "راجعت هذا الموضع",
  reviewed: "روجع {date}",
  showReviewed: "المواضع المراجعة ({n})",
  spotsFailed: "تعذّر تحميل المواضع.",
} as const;

export type MushafKey = keyof typeof mushafAr;

export function tMushaf(key: MushafKey): string {
  return mushafAr[key];
}
