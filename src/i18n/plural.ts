import type { Locale } from "@/lib/locale";
import { fill, num } from "@/lib/ui-format";

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** المعدود بصيغته في كلّ لغة. العربية على حال النصب كما في الشاشات («15 وجهاً»). */
const UNITS = {
  face: {
    ar: { one: "وجهاً", two: "وجهين", few: "{n} أوجه", many: "{n} وجهاً", other: "{n} وجه" },
    en: { one: "{n} page", other: "{n} pages" }, ru: { one: "{n} страница", few: "{n} страницы", many: "{n} страниц", other: "{n} страницы" },
  },
  time: {
    ar: { one: "مرة", two: "مرتين", few: "{n} مرات", many: "{n} مرة", other: "{n} مرة" },
    en: { one: "once", other: "{n} times" }, ru: { one: "{n} раз", few: "{n} раза", many: "{n} раз", other: "{n} раза" },
  },
  step: {
    ar: { one: "خطوة واحدة", two: "خطوتان", few: "{n} خطوات", many: "{n} خطوة", other: "{n} خطوة" },
    en: { one: "{n} step", other: "{n} steps" }, ru: { one: "{n} шаг", few: "{n} шага", many: "{n} шагов", other: "{n} шага" },
  },
  line: {
    ar: { one: "سطر", two: "سطران", few: "{n} أسطر", many: "{n} سطراً", other: "{n} سطر" },
    en: { one: "{n} line", other: "{n} lines" }, ru: { one: "{n} строка", few: "{n} строки", many: "{n} строк", other: "{n} строки" },
  },
  day: {
    ar: { other: "{n} يوم" },
    en: { one: "{n} day", other: "{n} days" }, ru: { one: "{n} день", few: "{n} дня", many: "{n} дней", other: "{n} дня" },
  },
  unit: {
    ar: { one: "وحدة", two: "وحدتان", few: "{n} وحدات", many: "{n} وحدة", other: "{n} وحدة" },
    en: { one: "{n} unit", other: "{n} units" }, ru: { one: "{n} урок", few: "{n} урока", many: "{n} уроков", other: "{n} урока" },
  },
  circle: {
    ar: { one: "حلقة", two: "حلقتان", few: "{n} حلقات", many: "{n} حلقة", other: "{n} حلقة" },
    en: { one: "{n} circle", other: "{n} circles" }, ru: { one: "{n} кружок", few: "{n} кружка", many: "{n} кружков", other: "{n} кружка" },
  },
  badge: {
    ar: { one: "وسام واحد", two: "وسامان", few: "{n} أوسمة", many: "{n} وساماً", other: "{n} وسام" },
    en: { one: "{n} badge", other: "{n} badges" }, ru: { one: "{n} награда", few: "{n} награды", many: "{n} наград", other: "{n} награды" },
  },
  station: {
    ar: { one: "محطة واحدة", two: "محطتان", few: "{n} محطات", many: "{n} محطة", other: "{n} محطة" },
    en: { one: "{n} station", other: "{n} stations" }, ru: { one: "{n} станция", few: "{n} станции", many: "{n} станций", other: "{n} станции" },
  },
} satisfies Record<string, Record<Locale, Forms>>;

export type CountedUnit = keyof typeof UNITS;

/** «وجهين» · «3 pages» · «5 страниц». */
export function counted(n: number, unit: CountedUnit, locale: Locale): string {
  const forms: Forms = UNITS[unit][locale];
  return fill(forms[new Intl.PluralRules(locale).select(n)] ?? forms.other, { n: num(n, locale) });
}

const PER_DAY: Record<Locale, string> = { ar: "{x}/يوم", en: "{x} a day", ru: "{x} в день" };
/** «3 أسطر/يوم» · «3 lines a day» · «3 строки в день». */
export const linesPerDay = (n: number, locale: Locale): string => fill(PER_DAY[locale], { x: counted(n, "line", locale) });
