import type { Locale } from "@/lib/locale";
import type { HijriSpan } from "@/lib/hijri-span";
import { fill, num } from "@/lib/ui-format";

// المدّة نصّاً: المفرد والمثنّى والجمع بكلّ لغة، ولا يُذكر الصفر. العربية: المثنّى بلا رقمٍ معه («سنتان» لا «2 سنتان»).

type Unit = keyof HijriSpan;
type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
/** NOM: «بقي سنتان». OBL: «قبل الموعد بسنتين». ACC: «تأخر موعده سنتين». ولا فرق بينها في غير العربية. */
export type SpanCase = "NOM" | "OBL" | "ACC";

const AR: Record<Unit, { one: [string, string, string]; two: [string, string]; few: string; many: string; other: string }> = {
  years: { one: ["سنة", "سنة", "سنةً"], two: ["سنتان", "سنتين"], few: "{n} سنوات", many: "{n} سنة", other: "{n} سنة" },
  months: { one: ["شهر", "شهر", "شهراً"], two: ["شهران", "شهرين"], few: "{n} أشهر", many: "{n} شهراً", other: "{n} شهر" },
  days: { one: ["يوم", "يوم", "يوماً"], two: ["يومان", "يومين"], few: "{n} أيام", many: "{n} يوماً", other: "{n} يوم" },
};
const OTHERS: Record<"en" | "ru", Record<Unit, Forms>> = {
  en: {
    years: { one: "{n} year", other: "{n} years" }, months: { one: "{n} month", other: "{n} months" }, days: { one: "{n} day", other: "{n} days" },
  },
  ru: {
    years: { one: "{n} год", few: "{n} года", many: "{n} лет", other: "{n} года" },
    months: { one: "{n} месяц", few: "{n} месяца", many: "{n} месяцев", other: "{n} месяца" },
    days: { one: "{n} день", few: "{n} дня", many: "{n} дней", other: "{n} дня" },
  },
};
const CASES: SpanCase[] = ["NOM", "OBL", "ACC"];

function part(unit: Unit, n: number, locale: Locale, as: SpanCase): string {
  const rule = new Intl.PluralRules(locale).select(n);
  if (locale !== "ar") return fill(OTHERS[locale][unit][rule] ?? OTHERS[locale][unit].other, { n: num(n, locale) });
  const f = AR[unit];
  if (rule === "one") return f.one[CASES.indexOf(as)]!;
  if (rule === "two") return f.two[as === "NOM" ? 0 : 1];
  return fill(rule === "few" || rule === "many" ? f[rule] : f.other, { n: num(n, "ar") });
}

/** «سنتان و5 أشهر و3 أيام». نصٌّ فارغٌ للمدّة الصفريّة. */
export function spanText(span: HijriSpan, locale: Locale, as: SpanCase = "NOM"): string {
  const parts = (["years", "months", "days"] as const).filter((u) => span[u] > 0).map((u) => part(u, span[u], locale, as));
  if (locale === "ar") return parts.join(" و");
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${locale === "ru" ? "и" : "and"} ${parts.at(-1)}`;
}

/** للفرق بين موعدين: الأيّام لا تُذكر مع الأشهر والسنوات. */
export const roughSpan = (s: HijriSpan): HijriSpan => (s.years || s.months ? { ...s, days: 0 } : s);
