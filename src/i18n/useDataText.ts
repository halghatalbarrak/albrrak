"use client";

import { useMemo } from "react";
import { dataText } from "./data-text";
import { useLocale, useT } from "./useT";

/** عرض قيمةٍ محفوظةٍ في القاعدة بلغة القارئ إن كانت من القيم الأصليّة للمنصّة. */
export function useDataText(): <T extends string | null | undefined>(value: T) => T {
  const t = useT("data");
  const locale = useLocale();
  return useMemo(() => <T extends string | null | undefined>(value: T) => (value ? dataText(value, locale, t) : value) as T, [t, locale]);
}
