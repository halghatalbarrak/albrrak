// تنسيق العرض بحسب اللغة لصفحات الإدارة: أرقامٌ، ونِسَب، وأوقات بتوقيت مكّة، ونصوصٌ بمتغيّرات.
import { fmtNum } from "./format";
import type { Locale } from "./locale";
import { makkahDayDate } from "./makkah-day";

const TZ = "Asia/Riyadh";
/** وسوم Intl للتاريخ الميلاديّ والهجريّ بلغة القارئ، لمن يحتاج صيغةً خاصّة. */
export const INTL: Record<Locale, string> = { ar: "ar-SA-u-ca-gregory-nu-latn", en: "en-GB", ru: "ru" };
export const HIJRI: Record<Locale, string> = {
  ar: "ar-SA-u-ca-islamic-umalqura-nu-latn", en: "en-u-ca-islamic-umalqura", ru: "ru-u-ca-islamic-umalqura",
};

const GROUP: Record<Locale, string> = { ar: ",", en: ",", ru: " " };

/** عددٌ بفواصل الآلاف. */
export function num(n: number, locale: Locale): string {
  const [int, frac] = String(n).split(".");
  const s = int.replace(/\B(?=(\d{3})+$)/g, GROUP[locale]);
  return fmtNum(frac ? `${s}${locale === "ru" ? "," : "."}${frac}` : s, locale);
}

export const percent = (n: number | null, locale: Locale): string =>
  n === null ? "—" : `${fmtNum(n, locale)}%`;

/** الساعة بتوقيت مكّة. */
export const clock = (iso: string, locale: Locale): string =>
  new Intl.DateTimeFormat(INTL[locale], { hour: "numeric", minute: "2-digit", hour12: locale === "ar", timeZone: TZ }).format(new Date(iso));

/** اسم يوم الأسبوع. */
export const weekday = (iso: string, locale: Locale, width: "long" | "short" | "narrow" = "long"): string =>
  new Intl.DateTimeFormat(INTL[locale], { weekday: width, timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

/** «٥ رجب» — يومٌ وشهرٌ هجريّان. */
export const hijriDayMonth = (iso: string, locale: Locale): string =>
  new Intl.DateTimeFormat(HIJRI[locale], { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** «الأحد ٢٥ رجب (٣ يناير)»: ما يكفي لمدّةٍ قريبة، بالتقويمين. */
export const bothCalendars = (iso: string, locale: Locale): string =>
  `${weekday(iso, locale)} ${hijriDayMonth(iso, locale)} (${new Intl.DateTimeFormat(INTL[locale], { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))})`;

/** التاريخ كاملاً: اليوم والتاريخ والشهر والسنة، بالهجريّ (أمّ القرى) وبالميلاديّ. */
export function fullDate(iso: string, locale: Locale): { hijri: string; gregorian: string } {
  const at = new Date(`${iso}T00:00:00Z`);
  const dmy = (tag: string) => {
    const parts = new Intl.DateTimeFormat(tag, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).formatToParts(at);
    return ["day", "month", "year"].map((type) => parts.find((p) => p.type === type)?.value).join(" ");
  };
  const [h, g] = { ar: ["هـ", "م"], en: [" AH", ""], ru: [" г. х.", " г."] }[locale];
  return { hijri: `${weekday(iso, locale)} ${dmy(HIJRI[locale])}${h}`, gregorian: `${dmy(INTL[locale])}${g}` };
}

/** «رجب ١٤٤٨» — شهرٌ وسنةٌ هجريّان. */
export function hijriMonthYear(iso: string, locale: Locale): string {
  const p = new Intl.DateTimeFormat(HIJRI[locale], { month: "long", year: "numeric", timeZone: "UTC" }).formatToParts(new Date(`${iso}T00:00:00Z`));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("month")} ${g("year")}`;
}

/** يملأ {name} في نصٍّ من القاموس. */
export const fill = (text: string, vars: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** كم مضى على وقتٍ قريب: دقائق، ثمّ ساعات اليوم نفسه، ثمّ «أمس» فأيّام الأسبوع بتوقيت مكّة، ثمّ تاريخه الهجريّ. null: أقلّ من دقيقة. */
export function ago(iso: string, now: Date, locale: Locale): string | null {
  const at = new Date(iso), minutes = Math.floor((now.getTime() - at.getTime()) / 60_000), day = makkahDayDate(at);
  if (minutes < 1) return null;
  const say = (n: number, unit: "minute" | "hour" | "day") => new Intl.RelativeTimeFormat(locale === "ar" ? "ar-u-nu-latn" : INTL[locale], { numeric: "auto" }).format(-n, unit).replace(/^(\S+ \S+) واحدة$/, "$1");
  if (minutes < 60) return say(minutes, "minute");
  const days = Math.round((Date.parse(makkahDayDate(now)) - Date.parse(day)) / 86_400_000);
  return days < 1 ? say(Math.floor(minutes / 60), "hour") : days < 7 ? say(days, "day") : hijriDayMonth(day, locale);
}
