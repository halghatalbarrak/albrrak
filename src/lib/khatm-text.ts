import type { KhatmResult } from "@/server/estimate-khatm";
import { roughSpan, spanText } from "@/i18n/span";
import { hijriSpan, khatmTrend, type KhatmTrend } from "./hijri-span";
import type { Locale } from "./locale";
import { makkahDayDate } from "./makkah-day";
import { fill, fullDate, percent } from "./ui-format";

/** نصوص بطاقة الختمة، من قاموسها: `t` للشاشة بلغتها، وللرسائل العربية. */
type Words = (key: string) => string;

/** الباقي من اليوم. وإن حلّ الموعد فلا مدّة. */
export function remainingText(date: string, today: string, t: Words, locale: Locale): string {
  return date > today ? fill(t("remaining"), { span: spanText(hijriSpan(today, date), locale) }) : t("due");
}

export function trendText(trend: KhatmTrend, t: Words, locale: Locale): string {
  if (trend.kind !== "AHEAD" && trend.kind !== "BEHIND") return t(trend.kind);
  const span = spanText(roughSpan(trend.span), locale, trend.kind === "AHEAD" ? "OBL" : "ACC");
  const text = fill(t(trend.kind), { span });
  // «بـ3 أشهر» و«بشهرين».
  return locale === "ar" ? text.replace(/بـ(?=[^\d])/, "ب") : text;
}

/** سطر الختمة في رسائل وليّ الأمر. null لمن لا موعد له. */
export function khatmMessageLine(khatm: KhatmResult | null | undefined, t: Words, today: string = makkahDayDate(new Date())): string | null {
  if (khatm?.kind !== "DATE") return null;
  const trend = khatmTrend(khatm.date, khatm.previousDate);
  return [
    fill(t("messageLine"), { ...fullDate(khatm.date, "ar"), remaining: remainingText(khatm.date, today, t, "ar") }),
    khatm.donePct !== null && fill(t("done"), { pct: percent(khatm.donePct, "ar") }),
    trend.kind !== "NOT_ENOUGH" && trendText(trend, t, "ar"),
  ].filter(Boolean).join(". ");
}
