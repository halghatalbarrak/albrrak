// أوقات الشاشة: الصلوات وتوقيت مكّة واختيار المقطع الجاري — يشترك فيها الخادم والمتصفّح.

export type Prayer = "FAJR" | "DHUHR" | "ASR" | "MAGHRIB" | "ISHA";
export const PRAYERS: readonly Prayer[] = ["FAJR", "DHUHR", "ASR", "MAGHRIB", "ISHA"];

const TZ = "Asia/Riyadh";

/** "HH:MM" بتوقيت مكّة للحظةٍ مطلقة. */
export function hhmmMakkah(instant: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant);
}

/** يوم الأسبوع (٠=الأحد … ٦=السبت) لتاريخٍ مدنيّ YYYY-MM-DD — ثابتٌ لا يتأثّر بالمنطقة الزمنيّة. */
export function weekdayOf(dateISO: string): number {
  return new Date(`${dateISO}T00:00:00Z`).getUTCDay();
}

/**
 * المقطع الجاري: أوّل نافذةٍ تحوي اللحظة. البداية شاملة والنهاية حصريّة.
 */
export function pickActiveWindow<T extends { startMs: number; endMs: number }>(windows: readonly T[], nowMs: number): T | null {
  for (const w of windows) if (nowMs >= w.startMs && nowMs < w.endMs) return w;
  return null;
}
