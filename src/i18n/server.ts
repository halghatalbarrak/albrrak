// لغة الطلب على الخادم: من ملفّ تعريف اللغة، والعربية خارج الطلبات (الاختبارات والمهامّ المجدولة).
import { cookies } from "next/headers";
import { LOCALE_COOKIE, resolveLocale, type Locale } from "@/lib/locale";
import { fill } from "@/lib/ui-format";
import { dataText } from "./data-text";
import { t, type Domain } from "./index";

export async function serverLocale(): Promise<Locale> {
  try {
    return resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  } catch {
    return "ar";
  }
}

export type ServerText = (key: string, vars?: Record<string, string | number>) => string;

/** نصوص نطاقٍ بلغة الطلب. */
export async function serverText(domain: Domain = "server"): Promise<ServerText> {
  const locale = await serverLocale();
  return (key, vars) => fill(t(locale, domain, key), vars ?? {});
}

/** `dataText` بلغة الطلب: لقيم القاعدة التي تدخل في نصٍّ يصوغه الخادم. */
export async function serverDataText(): Promise<(value: string) => string> {
  const locale = await serverLocale();
  return (value) => dataText(value, locale, (key) => t(locale, "data", key));
}
