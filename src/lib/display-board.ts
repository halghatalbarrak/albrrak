// الشاشة الافتراضيّة: الساعة والصلاة القادمة ومواقيت اليوم، وفي شريطها الإعلان القصير. دوالّ نقيّة.
import { PRAYERS, type Prayer } from "./display-schedule";
import type { Frame, FrameAd } from "./display-seasons";

/** مواقيت يومٍ مدنيّ: الصلوات الخمس والشروق. */
export interface PrayerDay { day: string; at: Record<Prayer | "SUNRISE", number> }
export const BOARD_ROWS = ["FAJR", "SUNRISE", "DHUHR", "ASR", "MAGHRIB", "ISHA"] as const;
export const BOARD_SEC = 20;
const AD_SEC = 10, BAR_CHARS = 110;

/** الصلاة القادمة وما بقي لها بالدقائق. الشروق ليس صلاة. بعد العشاء ⟵ فجر الغد. */
export function nextPrayer(days: readonly PrayerDay[], nowMs: number): { prayer: Prayer; minutes: number } | null {
  for (const d of days) for (const prayer of PRAYERS) if (d.at[prayer] > nowMs) return { prayer, minutes: Math.ceil((d.at[prayer] - nowMs) / 60_000) };
  return null;
}

/** ما يسعه الشريط سطراً. والأطول أو ما فيه صورةٌ يبقى شاشةً وحده. */
export const inBar = (a: FrameAd): boolean => !a.url && !!a.text && a.text.length <= BAR_CHARS && !a.text.includes("\n");
/** إعلان الشريط الآن: تتبدّل الإعلانات كلّ 10 ثوانٍ. */
export const barAd = (ads: readonly FrameAd[], nowMs: number): string | null => {
  const short = ads.filter(inBar);
  return short.length ? short[Math.floor(nowMs / (AD_SEC * 1000)) % short.length]!.text : null;
};

/** اللوحة أصل الشاشة: تظهر أوّلاً، وتعود بعد كلّ صورةٍ أو إعلان. وبلا صورٍ تبقى وحدها. */
export const withBoard = (frames: readonly Frame[]): (Frame | { type: "board"; durationSec: number })[] => {
  const board = { type: "board" as const, durationSec: BOARD_SEC };
  return frames.length ? frames.flatMap((f) => [board, f]) : [board];
};
