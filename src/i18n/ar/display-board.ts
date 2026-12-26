import type { Prayer } from "@/lib/display-schedule";

// نصوص الشاشة الافتراضيّة. عربيّةٌ دائماً: جمهورها أهل المسجد.
export const BOARD = {
  title: "حلقات مسجد البراك",
  next: "الصلاة القادمة",
  after: "بعد {t}",
  ad: "إعلان",
  verse: "﴿ وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ ﴾",
  verseRef: "سورة القمر: 17",
  shows: [["حلقات العصر", "من العصر إلى المغرب"], ["حلقات المغرب", "من المغرب إلى العشاء"], ["مُدَّكِر", "الأربعاء بعد العشاء"]],
} as const;
export const PRAYER_NAME: Record<Prayer | "SUNRISE", string> = { FAJR: "الفجر", SUNRISE: "الشروق", DHUHR: "الظهر", ASR: "العصر", MAGHRIB: "المغرب", ISHA: "العشاء" };

const count = (n: number, [one, two, few, many]: readonly [string, string, string, string]) => n === 1 ? one : n === 2 ? two : `${n} ${n <= 10 ? few : many}`;
/** «23 دقيقة»، «ساعتين و5 دقائق». */
export function spanAr(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && count(h, ["ساعة", "ساعتين", "ساعات", "ساعة"]), m && count(m, ["دقيقة", "دقيقتين", "دقائق", "دقيقة"])].filter(Boolean).join(" و");
}
