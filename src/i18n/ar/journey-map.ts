// خريطة «رحلتي»: المحطات والنجوم وصناديق الكنز.

export const journeyMapAr = {
  title: "خريطة رحلتي",
  gate: "ختم المرحلة",
  station: "المحطة {n}",
  DONE: "منجزة",
  CURRENT: "المحطة الحاليّة",
  LOCKED: "مقفلة",
  stars: "النجوم: {n} من 3",
  starsWhy: "النجوم بحسب الإتقان عند الاختبار.",
  noStars: "لم تُختبر هذه المحطة بعد، فلا نجوم لها.",
  unlock: "تُفتح بعد إتمام المحطة التي قبلها.",
  now: "أنت هنا الآن. أتمّها لتنتقل إلى ما بعدها.",
  progress: "أُنجز {done} من {total}",
  chest: "صندوق الكنز",
  chestOpen: "فُتح بإتمام المحطة {n}.",
  chestShut: "يُفتح بإتمام المحطة {n}.",
  open: "مفتوح",
  shut: "مغلق",
  prev: "الجزء السابق",
  next: "الجزء التالي",
  part: "الجزء {n} من {total}",
  allDone: "أُتمّت محطات هذه المرحلة كلّها.",
  show: "خريطة الرحلة",
  hide: "إخفاء الخريطة",
  pages: "الصفحات {a} – {b}",
  empty: "لا خريطة لهذا البرنامج الآن.",
  failed: "تعذّر تحميل الخريطة.",
  retry: "أعد المحاولة",
} as const;

export type JourneyMapKey = keyof typeof journeyMapAr;
