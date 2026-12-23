"use client";

import type { KhatmResult } from "@/server/estimate-khatm";
import { ui } from "@/components/ui";
import { fill, fullDate } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";

/** تاريخ الختمة المتوقّع حيثما ظهر: هجريٌّ وميلاديٌّ كاملان، وتحته ما لم يدخل في الحساب. */
export function KhatmDate({ khatm }: { khatm: KhatmResult }) {
  const t = useT("khatm");
  const locale = useLocale();
  const muted = { color: ui.color.muted };
  if (khatm.kind !== "DATE")
    return <span data-testid="khatm-date" style={khatm.kind === "COMPLETE" ? { color: ui.color.success } : muted}>{t(khatm.kind)}</span>;
  const { hijri, gregorian } = fullDate(khatm.date, locale);
  const note = !khatm.holidaysThrough ? t("noHolidays")
    : khatm.date > khatm.holidaysThrough ? fill(t("holidaysThrough"), { date: fullDate(khatm.holidaysThrough, locale).hijri }) : null;
  return (
    <span data-testid="khatm-date" style={{ display: "inline-block", whiteSpace: "normal" }}>
      <span style={{ display: "block" }}>{hijri}</span>
      <span style={{ display: "block" }}>{gregorian}</span>
      {note && <span style={{ display: "block", fontSize: ui.text.xs, ...muted }}>{note}</span>}
    </span>
  );
}
