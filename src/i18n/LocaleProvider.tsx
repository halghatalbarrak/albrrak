"use client";

import { createContext, use, useContext, type ReactNode } from "react";
import type { Locale } from "@/lib/locale";
import { dictsReady, loadDicts } from "./client";

const LocaleContext = createContext<Locale>("ar");

/** يحمل لغة الطلب (cookie) إلى المكوّنات، فيطابق رسمُ الخادم رسمَ المتصفّح. */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  if (!dictsReady(locale)) use(loadDicts(locale));
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export const useLocale = (): Locale => useContext(LocaleContext);
