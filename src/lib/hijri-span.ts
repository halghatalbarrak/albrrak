import { addDays, hijriParts } from "./hijri-month";
import { dayDiff } from "./makkah-day";

/** مدّةٌ بالتقويم الهجريّ (أمّ القرى). */
export interface HijriSpan { years: number; months: number; days: number }

/** من يومٍ إلى يومٍ بعده: السنوات والأشهر الهجريّة الكاملة، ثمّ ما بقي من الأيّام. وإن لم يكن بعده فأصفار. */
export function hijriSpan(from: string, to: string): HijriSpan {
  if (to <= from) return { years: 0, months: 0, days: 0 };
  const a = hijriParts(from), b = hijriParts(to);
  let months = (b.year - a.year) * 12 + b.month - a.month;
  let days = b.day - a.day;
  if (days < 0) {
    // من يومه في الشهر السابق (أو آخره إن كان أقصر) إلى اليوم.
    const lastMonth = hijriParts(addDays(to, -b.day)).day;
    days = lastMonth - Math.min(a.day, lastMonth) + b.day;
    months--;
  }
  return { years: Math.floor(months / 12), months: months % 12, days };
}

/** أقلّ من أسبوعٍ فرقاً ⟵ على وتيرته. */
export const SAME_PACE_DAYS = 7;
/** تأخّر أكثر من شهرٍ ⟵ في قائمة المتابعة. */
export const LATE_KHATM_DAYS = 30;

export type KhatmTrend = { kind: "AHEAD" | "BEHIND"; span: HijriSpan; days: number } | { kind: "SAME" } | { kind: "NOT_ENOUGH" };

/** الموعد من أداء آخر ٣٠ يوماً، أمام الموعد المحسوب ممّا قبلها. */
export function khatmTrend(date: string, previous: string | null | undefined): KhatmTrend {
  if (!previous) return { kind: "NOT_ENOUGH" };
  const days = dayDiff(date, previous);
  if (Math.abs(days) < SAME_PACE_DAYS) return { kind: "SAME" };
  return days < 0 ? { kind: "AHEAD", span: hijriSpan(date, previous), days: -days } : { kind: "BEHIND", span: hijriSpan(previous, date), days };
}

export const isLateKhatm = (k: { kind: string; date?: string; previousDate?: string | null }): boolean =>
  k.kind === "DATE" && !!k.previousDate && dayDiff(k.date!, k.previousDate) > LATE_KHATM_DAYS;
