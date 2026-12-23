"use client";

import { useMemo } from "react";
import { t, type Domain } from "./index";
import { useLocale } from "./LocaleProvider";

export { useLocale } from "./LocaleProvider";

/**
 * خطّاف نصوصٍ لنطاقٍ باللغة المعروضة، مع ارتدادٍ إلى العربية (التوطين، PR-1a).
 * الاستعمال: `const t = useT("muddakir"); t("programName")`.
 */
export function useT(domain: Domain): (key: string) => string {
  const locale = useLocale();
  return useMemo(() => (key: string) => t(locale, domain, key), [locale, domain]);
}
