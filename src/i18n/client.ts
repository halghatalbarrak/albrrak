// قواميس الشاشات: العربية مع الصفحة، والإنجليزية والروسية في ملفٍّ منفصلٍ لا يُنزَّل إلا لمن اختارها.
// (السجلّ الكامل «./index» للخادم والاختبارات.)
import type { Locale } from "@/lib/locale";
import * as ar from "./ar";
import type { Domain } from "./index";

type Dicts = Record<string, Record<string, string>>;

const loaded: Partial<Record<Locale, Dicts>> = { ar: ar as unknown as Dicts };
const pending: Partial<Record<Locale, Promise<void>>> = {};

export const dictsReady = (locale: Locale): boolean => !!loaded[locale];

/** ينزّل قاموس اللغة مرّةً واحدة. إن تعذّر بقيت النصوص بالعربية وأُعيدت المحاولة في الصفحة التالية. */
export function loadDicts(locale: Locale): Promise<void> {
  return (pending[locale] ??= (locale === "ru" ? import("./ru") : import("./en"))
    .then((m) => { loaded[locale] = m as unknown as Dicts; }, () => { loaded[locale] = loaded.ar; }));
}

export const clientText = (locale: Locale, domain: Domain, key: string): string =>
  loaded[locale]?.[domain]?.[key] ?? loaded.ar![domain]![key] ?? key;
