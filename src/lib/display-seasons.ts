// صور المسجد: أيّ الصور تظهر في يومٍ ووقت؟ (بند ١٠) دوالّ نقيّة يشترك فيها الخادم والمتصفّح والاختبارات.
//
// الأولويّة: موسم اليوم الواحد، ثمّ موسم الفترة (الأقصر أوّلاً)، ثمّ الشهر الهجريّ، ثمّ الافتراضيّة.
// وما لا صورَ مناسبةً له يُنتقل عنه إلى التالي، وآخر السلسلة خلفيّة الشاشة، فلا تظهر فارغة.
import { addDays, hijriParts } from "./hijri-month";
import { weekdayOf, type Prayer } from "./display-schedule";

export const FIRST_YEAR = 1448, LAST_YEAR = 1457;
export const YEARS: readonly number[] = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);

/** المواسم التي تُعرف من التاريخ وحده. */
export const AUTO_SEASONS = [
  "ASHURA", "SHABAN_LAST", "RAMADAN", "RAMADAN_LAST", "EID_FITR", "SHAWWAL_SIX", "HIJJAH_TEN", "HAJJ", "ARAFAH", "EID_ADHA",
  "FRIDAY", "WHITE_DAYS", "FOUNDING_DAY", "NATIONAL_DAY",
] as const;
/** المواسم التي يحدّد المدير موعدها لكلّ عام. */
export const DATED_SEASONS = ["SCHOOL_START", "EXAMS", "MID_BREAK", "SUMMER", "KHATM_CEREMONY", "SPECIAL_1", "SPECIAL_2", "SPECIAL_3"] as const;
export const SEASONS = [...AUTO_SEASONS, ...DATED_SEASONS] as const;
export type Season = (typeof SEASONS)[number];
export const MONTH_SLOTS = Array.from({ length: 12 }, (_, i) => `M${i + 1}`);
export const DEFAULT_SLOT = "DEFAULT", AD_SLOT = "AD";
export const isDated = (slot: string): boolean => (DATED_SEASONS as readonly string[]).includes(slot);
export const isSpecial = (slot: string): boolean => slot.startsWith("SPECIAL_");
export const isImageSlot = (slot: string): boolean => slot === DEFAULT_SLOT || MONTH_SLOTS.includes(slot) || (SEASONS as readonly string[]).includes(slot);

/** التاريخ الهجريّ ليومٍ مدنيّ بعد تعديل الرؤية (‎+١‎ يقدّم التاريخ يوماً). */
export const hijriOf = (day: string, adjust = 0) => hijriParts(addDays(day, adjust));

export interface SeasonDate { year: number; season: string; startsOn: string; endsOn: string }
export interface ActiveSeason { slot: Season; /** العام الذي تُؤخذ صوره */ year: number; /** طوله بالأيّام */ days: number }

/** مواسم اليوم مرتّبةً بالأولويّة. */
export function activeSeasons(day: string, adjust = 0, dates: readonly SeasonDate[] = []): ActiveSeason[] {
  const h = hijriOf(day, adjust), { month: m, day: d, year } = h;
  const out: ActiveSeason[] = [];
  const add = (on: boolean, slot: Season, days: number) => { if (on) out.push({ slot, year, days }); };
  add(m === 1 && (d === 9 || d === 10), "ASHURA", 2);
  add(m === 8 && hijriOf(addDays(day, 7), adjust).month === 9, "SHABAN_LAST", 7); // شعبان ٢٩ أو ٣٠: يُعرف بما بعده
  add(m === 9 && d <= 20, "RAMADAN", 20);
  add(m === 9 && d > 20, "RAMADAN_LAST", 10);
  add(m === 10 && d <= 3, "EID_FITR", 3);
  add(m === 10 && d >= 4, "SHAWWAL_SIX", 27);
  add(m === 12 && d <= 8, "HIJJAH_TEN", 8);
  add(m === 12 && d >= 8 && d <= 13, "HAJJ", 6);
  add(m === 12 && d === 9, "ARAFAH", 1);
  add(m === 12 && d >= 10 && d <= 13, "EID_ADHA", 4);
  // لا تُصام أيّام البيض في رمضان (فرضٌ)، ولا الثالث عشر من ذي الحجّة (تشريق)، فلا تغلب صورُها موسمَهما.
  add(d >= 13 && d <= 15 && m !== 9 && !(m === 12 && d === 13), "WHITE_DAYS", 3);
  add(day.endsWith("-02-22"), "FOUNDING_DAY", 1);
  add(day.endsWith("-09-23"), "NATIONAL_DAY", 1);
  for (const s of dates)
    if (s.startsOn <= day && day <= s.endsOn && isDated(s.season))
      out.push({ slot: s.season as Season, year: s.year, days: (Date.parse(s.endsOn) - Date.parse(s.startsOn)) / 86_400_000 + 1 });
  add(weekdayOf(day) === 5, "FRIDAY", 1);
  // الأقصر أوّلاً؛ والجمعة آخر مواسم اليوم الواحد لأنّها تتكرّر كلّ أسبوع (الفرز ثابتٌ وهي آخر ما أُضيف).
  return out.sort((a, b) => a.days - b.days);
}

export interface LibraryImage { year: number | null; slot: string; hidden: boolean; prayers: readonly string[] }

export interface Pick<T> { slot: string; year: number | null; images: T[] }

/**
 * صور خانةٍ في عامٍ عند صلاة. إن لم يكن للخانة أيّ صورةٍ في هذا العام أُخذت من أقرب عامٍ سابق.
 * وما أخفاه المدير في هذا العام مقصود: لا يُستبدل بصور عامٍ سابق.
 */
function slotImages<T extends LibraryImage>(images: readonly T[], slot: string, year: number, prayer: Prayer): Pick<T> {
  const mine = images.filter((i) => i.slot === slot && i.year !== null && i.year <= year);
  const from = mine.length ? Math.max(...mine.map((i) => (i.year === year || !i.hidden ? i.year! : 0))) : year;
  return { slot, year: from, images: visible(mine.filter((i) => i.year === from), prayer) };
}

const visible = <T extends LibraryImage>(images: readonly T[], prayer: Prayer): T[] =>
  images.filter((i) => !i.hidden && (i.prayers.length === 0 || i.prayers.includes(prayer)));

/** الصور التي تظهر في يومٍ عند صلاة، بترتيبها المُمرَّر. `images: []` = لا صور في أيّ خانة. */
export function pickImages<T extends LibraryImage>(day: string, prayer: Prayer, images: readonly T[], opts: { adjust?: number; dates?: readonly SeasonDate[] } = {}): Pick<T> {
  const h = hijriOf(day, opts.adjust);
  const slots = [...activeSeasons(day, opts.adjust, opts.dates), { slot: `M${h.month}`, year: h.year }];
  for (const s of slots) {
    const p = slotImages(images, s.slot, s.year, prayer);
    if (p.images.length) return p;
  }
  return { slot: DEFAULT_SLOT, year: null, images: visible(images.filter((i) => i.slot === DEFAULT_SLOT), prayer) };
}

export interface FrameImage { url: string; durationSec: number | null }
export interface FrameAd { url: string | null; text: string | null; durationSec: number | null; everyN: number }
export type Frame = { type: "images"; urls: string[]; durationSec: number } | { type: "ad"; url: string | null; text: string | null; durationSec: number };

const MAX_IMAGES = 600; // سقف الدورة حين تتباعد أعداد الصور ومواعيد الإعلانات
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * دورة العرض: `perView` صوراً معاً، وبعد كلّ N صورة إعلانُها. تنتهي الدورة حيث تعود إلى أوّلها بلا انقطاع،
 * ولا تبقى خانةٌ فارغة إن لم يقبل عدد الصور القسمة (تُكمَل من أوّل الصور).
 */
export function buildFrames(images: readonly FrameImage[], ads: readonly FrameAd[], perView: number, durationSec: number): Frame[] {
  const k = images.length;
  const size = Math.min(Math.max(1, perView), Math.max(1, k));
  const total = Math.min(MAX_IMAGES, [size, ...(k ? ads.map((a) => a.everyN) : [])].reduce((t, n) => (t * n) / gcd(t, n), Math.max(1, k)));
  const frames: Frame[] = [];
  const ad = (a: FrameAd): Frame => ({ type: "ad", url: a.url, text: a.text, durationSec: a.durationSec ?? durationSec });
  if (!k) return ads.map(ad);
  for (let shown = 0; shown < total; shown += size) {
    const set = Array.from({ length: size }, (_, i) => images[(shown + i) % k]!);
    // صورٌ معاً لكلٍّ مدّتها: تبقى الأطولَ منها.
    frames.push({ type: "images", urls: set.map((i) => i.url), durationSec: Math.max(...set.map((i) => i.durationSec ?? durationSec)) });
    for (const a of ads) if (Math.floor((shown + size) / a.everyN) > Math.floor(shown / a.everyN)) frames.push(ad(a));
  }
  return frames;
}
