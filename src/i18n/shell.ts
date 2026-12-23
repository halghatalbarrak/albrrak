// نصوص هيكل الصفحة (القائمة والترويسة) بلغاتها الثلاث. منفصلةٌ عن سجلّ القواميس «./index»
// لأنّ الهيكل في كلّ صفحة: استيراد السجلّ هنا يحمّل كلّ القواميس مع كلّ صفحة.
import type { Locale } from "@/lib/locale";
import { navAr, type NavKey } from "./ar/nav";
import { navEn } from "./en/nav";
import { navRu } from "./ru/nav";
import { appshellAr, type AppshellKey } from "./ar/appshell";
import { appshellEn } from "./en/appshell";
import { appshellRu } from "./ru/appshell";

const NAV: Record<Locale, Record<NavKey, string>> = { ar: navAr, en: navEn, ru: navRu };
const SHELL: Record<Locale, Record<AppshellKey, string>> = { ar: appshellAr, en: appshellEn, ru: appshellRu };

export const navText = (locale: Locale, key: NavKey): string => NAV[locale][key];
export const shellText = (locale: Locale, key: AppshellKey): string => SHELL[locale][key];
