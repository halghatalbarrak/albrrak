"use client";

import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";

/** مقطع اليوم القرآنيّ: «الجزء 1» أو «الجزآن 1 و2». */
export function useSegmentText(): (juzs: readonly number[]) => string {
  const t = useT("listeners");
  const locale = useLocale();
  return ([a, b]) => (a === undefined ? "" : fill(t(b === undefined ? "juzOne" : "juzTwo"), { a: num(a, locale), b: num(b ?? 0, locale) }));
}
