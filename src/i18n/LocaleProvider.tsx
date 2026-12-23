"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Locale } from "@/lib/locale";

const LocaleContext = createContext<Locale>("ar");

/** يحمل لغة الطلب (cookie) إلى المكوّنات، فيطابق رسمُ الخادم رسمَ المتصفّح. */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export const useLocale = (): Locale => useContext(LocaleContext);
