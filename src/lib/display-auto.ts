// الجدول التلقائيّ لشاشة المسجد (بند ١٠): ما الذي يُعرض ومتى؟ دوالّ نقيّة بلحظاتٍ مطلقة.
//
// الأحد–الخميس من العصر إلى المغرب: حلقات العصر · من المغرب إلى العشاء: حلقات المغرب ·
// الأربعاء بعد العشاء ثلاث ساعات: مُدَّكِر · وباقي الأوقات وأيّام إجازات الحلقات: صور المسجد.
import { isClassDay, type HolidayRange } from "./circle-days";
import { PRAYERS, weekdayOf, type Prayer } from "./display-schedule";
import { addDays } from "./hijri-month";

export type Show = "ASR" | "MAGHRIB" | "MUDDAKIR";
export const SHOWS: readonly Show[] = ["ASR", "MAGHRIB", "MUDDAKIR"];
const WEDNESDAY = 3;
export const MUDDAKIR_HOURS = 3;

export type PrayerMs = Record<Prayer, number>;
export interface ShowWindow { show: Show; startMs: number; endMs: number }

/** عروض يومٍ (YYYY-MM-DD بمكّة). فارغةٌ في الإجازة وفي الجمعة والسبت. */
export function showWindows(day: string, prayers: PrayerMs, holidays: readonly HolidayRange[] = []): ShowWindow[] {
  if (!isClassDay(day, holidays)) return [];
  const all: ShowWindow[] = [
    { show: "ASR", startMs: prayers.ASR, endMs: prayers.MAGHRIB },
    { show: "MAGHRIB", startMs: prayers.MAGHRIB, endMs: prayers.ISHA },
  ];
  if (weekdayOf(day) === WEDNESDAY) all.push({ show: "MUDDAKIR", startMs: prayers.ISHA, endMs: prayers.ISHA + MUDDAKIR_HOURS * 3_600_000 });
  return all.filter((w) => w.endMs > w.startMs);
}

export interface Segment { startMs: number; endMs: number; show: Show | null; /** اليوم بمكّة */ day: string; /** آخر صلاةٍ دخل وقتها */ prayer: Prayer }

/**
 * يقسم المدّة من منتصف ليل `day` إلى آخر `days` أيّام مقاطعَ متّصلةً بلا فراغ: البداية شاملةٌ والنهاية لا.
 * يُقطع عند كلّ صلاة (صورها تتبدّل) وعند منتصف الليل (يتبدّل اليوم) وعند حدّي كلّ عرض.
 */
export function segments(day: string, days: number, midnightMs: (day: string) => number, prayersOf: (day: string) => PrayerMs, holidays: readonly HolidayRange[] = []): Segment[] {
  const list = Array.from({ length: days + 1 }, (_, i) => addDays(day, i - 1)); // من الأمس: عشاؤه يمتدّ إلى فجر اليوم
  const prayers = list.flatMap((d) => { const p = prayersOf(d); return PRAYERS.map((prayer) => ({ prayer, at: p[prayer] })); }).sort((a, b) => a.at - b.at);
  const windows = list.flatMap((d) => showWindows(d, prayersOf(d), holidays));
  const from = midnightMs(day), to = midnightMs(addDays(day, days));
  const cuts = [...new Set([...list.map(midnightMs), to, ...prayers.map((p) => p.at), ...windows.flatMap((w) => [w.startMs, w.endMs])])]
    .filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  return cuts.slice(0, -1).map((startMs, i) => ({
    startMs, endMs: cuts[i + 1]!,
    show: windows.find((w) => w.startMs <= startMs && startMs < w.endMs)?.show ?? null,
    day: list.findLast((d) => midnightMs(d) <= startMs)!,
    prayer: prayers.findLast((p) => p.at <= startMs)!.prayer,
  }));
}
