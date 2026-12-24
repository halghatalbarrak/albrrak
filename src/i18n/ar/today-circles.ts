/** «حلقات اليوم». */
export const todayCirclesAr = {
  today: "اليوم",
  prevDay: "‹ السابق",
  nextDay: "التالي ›",
  loadFailed: "تعذّر تحميل حلقات اليوم.",
  retry: "إعادة المحاولة",
  noReport: "لا حلقات لك في هذه الصفحة.",
  noCircles: "لا حلقات مسندة إليك.",
  attendance: "الحضور",
  hifz: "الحفظ",
  tarseekh: "الترسيخ",
  murajaah: "المراجعة",
  of: "{n} من {total}",
  notUploadedToday: "لم تُرفع اليوم",
  notUploaded: "لم تُرفع في هذا اليوم",
  student: "الطالب",
  myPoints: "نقاطي اليوم: {n}",
  muddakirTitle: "حفّاظي اليوم",
  muddakirCompleted: "أتمّوا: {n} من {total}",
  newPages: "الصفحات الجديدة",
  ribat: "الربط",
  review: "المراجعة",
} as const;

export type TodayCirclesKey = keyof typeof todayCirclesAr;
