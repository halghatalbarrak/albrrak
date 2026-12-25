"use client";

import { useMemo } from "react";
import { fmtDate, formatAyah } from "@/lib/format";
import { surahNameIn } from "@/lib/surah-names-i18n";
import { counted, linesPerDay, type CountedUnit } from "./plural";
import { useLocale } from "./useT";

/** أسماء السور والآيات والتواريخ والمعدود باللغة المعروضة. التاريخ هجريّ بالعربية، وميلاديّ بغيرها. */
export function useFormat() {
  const locale = useLocale();
  return useMemo(() => ({
    /** فاصل القوائم. */
    comma: locale === "ar" ? "، " : ", ",
    surahName: (n: number) => surahNameIn(n, locale),
    formatAyah: (fromSurah: number, fromAyah: number, toSurah?: number, toAyah?: number) => formatAyah(fromSurah, fromAyah, toSurah, toAyah, locale),
    hijri: (iso: string) => fmtDate(iso, locale),
    counted: (n: number, unit: CountedUnit) => counted(n, unit, locale),
    linesPerDay: (n: number) => linesPerDay(n, locale),
  }), [locale]);
}
