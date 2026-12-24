"use client";

import { useLocale, useT } from "@/i18n/useT";
import type { LeaveSpan } from "@/lib/leave";
import { fill, fullDate, weekday } from "@/lib/ui-format";

/** ٢٠٢٦-٠٥-١٠ أحد: يومٌ مرجعيّ لأسماء أيّام الأسبوع. */
export const weekdayIso = (i: number) => `2026-05-${10 + i}`;

/** مدّة الاستئذان نصّاً: يومٌ، أو من/إلى، أو أيّامٌ من كلّ أسبوع. */
export function LeaveText({ leave }: { leave: LeaveSpan }) {
  const t = useT("leave");
  const locale = useLocale();
  const day = (iso: string) => { const d = fullDate(iso, locale); return `${d.hijri} (${d.gregorian})`; };
  if (leave.weekdays) return <>{fill(t("weekly"), { days: leave.weekdays.map((i) => weekday(weekdayIso(i), locale)).join(t("and")), a: day(leave.from), b: day(leave.to) })}</>;
  return <>{leave.from === leave.to ? day(leave.from) : fill(t("range"), { a: day(leave.from), b: day(leave.to) })}</>;
}
