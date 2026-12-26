import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from "adhan";

import { addDays, hijriParts } from "@/lib/hijri-month";
import type { PrayerDay } from "@/lib/display-board";
import { PRAYERS, type Prayer } from "@/lib/display-schedule";

// ═══════════════ مواقيت الصلاة للمدينة المنوّرة (DISPLAY_SCREEN_RULES §١٠) ═══════════════
//
// لا توجد في المنصّة دالّةٌ قائمةٌ تحسب مواقيت الصلاة (حقل Circle.timeSlot رمزيٌّ ASR/MAGHRIB لا حساب
// ساعةٍ فيه)، فتُحسب بمكتبة adhan: طريقة «أمّ القرى» (الرسميّة بالسعوديّة) ومذهب العصر «الجمهور/القياسيّ»
// (ظلّ المثل)، بإحداثيّات المسجد النبويّ. لا أوقاتٌ ثابتة. القرار من مدير المنصّة (أكتوبر ٢٠٢٦).
//
// رمضان: أمّ القرى تجعل العشاء بعد المغرب بـ١٢٠ دقيقة (بدل ٩٠ في سائر السنة). يُحدَّد رمضان بتقويم
// islamic-umalqura عبر Intl — لا بتواريخ مكتوبة.

const MADINAH = new Coordinates(24.4672, 39.6111); // المسجد النبويّ — مرجع الحساب
const RAMADAN_ISHA_AFTER_MAGHRIB_MIN = 120;

/** هل اليومُ المدنيّ (YYYY-MM-DD) في رمضان بتقويم أمّ القرى (الشهر التاسع)، بعد تعديل الرؤية؟ */
export const isRamadan = (dateISO: string, hijriAdjust = 0): boolean => hijriParts(addDays(dateISO, hijriAdjust)).month === 9;

/**
 * مواقيت الصلاة الخمس للمدينة المنوّرة ليومٍ مدنيّ (YYYY-MM-DD بتوقيت مكّة) — لحظاتٌ مطلقة.
 * يُبنى التاريخ محليّاً عند الظهر لاستخلاص (سنة/شهر/يوم) الصحيحة أيّاً كانت منطقة الخادم
 * (adhan يقرأ مكوّنات التاريخ محليّاً)، والنواتج لحظاتٌ مطلقةٌ مستقلّةٌ عن المنطقة.
 * في رمضان يُضبط العشاء على المغرب + ١٢٠ دقيقة (أمّ القرى).
 */
export function madinahPrayerTimes(dateISO: string, hijriAdjust = 0): Record<Prayer, Date> {
  const [y, m, d] = dateISO.split("-").map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0);
  const params = CalculationMethod.UmmAlQura();
  params.madhab = Madhab.Shafi; // الجمهور/القياسيّ
  const pt = new PrayerTimes(MADINAH, date, params);
  const times: Record<Prayer, Date> = { FAJR: pt.fajr, DHUHR: pt.dhuhr, ASR: pt.asr, MAGHRIB: pt.maghrib, ISHA: pt.isha };
  if (isRamadan(dateISO, hijriAdjust)) times.ISHA = new Date(pt.maghrib.getTime() + RAMADAN_ISHA_AFTER_MAGHRIB_MIN * 60_000);
  return times;
}

/** لحظات الصلوات الخمس (ms). */
export function madinahPrayerMs(dateISO: string, hijriAdjust = 0): Record<Prayer, number> {
  const t = madinahPrayerTimes(dateISO, hijriAdjust);
  return Object.fromEntries(PRAYERS.map((p) => [p, t[p].getTime()])) as Record<Prayer, number>;
}

/** مواقيت أيّامٍ متتالية بالشروق، للشاشة الافتراضيّة. */
export function prayerDays(from: string, days: number, hijriAdjust = 0): PrayerDay[] {
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i), [y, m, d] = day.split("-").map(Number);
    const sunrise = new PrayerTimes(MADINAH, new Date(y, m - 1, d, 12), CalculationMethod.UmmAlQura()).sunrise.getTime();
    return { day, at: { ...madinahPrayerMs(day, hijriAdjust), SUNRISE: sunrise } };
  });
}
