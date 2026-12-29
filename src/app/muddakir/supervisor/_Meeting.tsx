"use client";

import type { MeetingLogRow, MeetingStatus } from "@/server/muddakir-supervisor";
import { Button, sp, ui } from "@/components/ui";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill, num } from "@/lib/ui-format";

const MARKS = ["PRESENT", "ABSENT", "EXCUSED"] as const;

/** حضور لقاء الأسبوع. الضغط على المختار يلغيه. */
export function MeetingAttendance({ name, on, status, onSet }: { name: string; on: string; status: MeetingStatus; onSet: (status: MeetingStatus) => void }) {
  const t = useT("deputies");
  const locale = useLocale();
  return (
    <div data-testid="meeting-attendance" style={{ display: "flex", flexWrap: "wrap", gap: sp(2), alignItems: "center", marginTop: sp(2) }}>
      <span style={{ fontSize: ui.text.xs, color: ui.color.muted, flex: "1 1 100%" }}>{fill(t("attendance"), { date: bothCalendars(on, locale) })}</span>
      {MARKS.map((m) => (
        <Button key={m} size="sm" variant={status === m ? "primary" : "ghost"} aria-pressed={status === m} aria-label={`${t(m)}: ${name}`} onClick={() => onSet(status === m ? "NONE" : m)}>{t(m)}</Button>
      ))}
    </div>
  );
}

/** من قام بكلّ عمل، الأحدث أوّلاً. */
export function MeetingLog({ rows }: { rows: MeetingLogRow[] }) {
  const t = useT("deputies"), td = useDataText();
  const locale = useLocale();
  const n = (x: number | null) => (x === null ? "" : num(x, locale));
  return (
    <details data-testid="meeting-log">
      <summary style={{ cursor: "pointer", fontWeight: 700, minHeight: 44, display: "flex", alignItems: "center" }}>{t("log")}</summary>
      {rows.length === 0 ? <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("logEmpty")}</p> : (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: sp(2) }}>
          {rows.map((r, i) => (
            <li key={i} style={{ fontSize: ui.text.xs }}>
              <b>{fill(t(`a${r.act}`), { page: n(r.page), line: n(r.line), n: n(r.n) })}</b><br />
              <span style={{ color: ui.color.muted }}>{td(r.by)}{r.deputy && ` (${t("asDeputy")})`} · {bothCalendars(makkahDayDate(new Date(r.at)), locale)}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
