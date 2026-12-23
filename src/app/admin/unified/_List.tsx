"use client";

import { useState } from "react";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import { rowState, signed, tasksOf, type RowState } from "./_lib";
import type { PanelDetail, Student } from "./_types";
import c from "./unified.module.css";

type Filter = "ALL" | RowState | "SETUP" | "MISSING";
export type KhatmEntry = { kind: string; ts: number | null };

const FILTERS: [Filter, string][] = [
  ["ALL", "chipAll"], ["left", "chipLeft"], ["done", "chipDone"], ["away", "chipAway"], ["SETUP", "chipSetup"], ["MISSING", "chipMissing"],
];

const inFilter = (s: Student, state: RowState, f: Filter): boolean =>
  f === "ALL" ? true
    : f === "SETUP" ? s.setupStatus != null && !s.setupStatus.isComplete
      : f === "MISSING" ? (s.setupStatus?.warnings.length ?? 0) > 0
        : state === f;

/**
 * قائمة الطلاب: التقدّم، والبحث، والشرائح، وثلاث شَرطات للمهامّ عند كلّ طالب.
 * checked: المحدَّدون في التحديد المتعدّد، أو null خارجه. khatm: تقدير الختمة، أو null إن لم يُطلب ترتيبه.
 */
export function StudentList({ students, details, date, selected, checked, pending, khatm, onPick }: {
  students: Student[];
  details: ReadonlyMap<string, PanelDetail>;
  date: string;
  selected: string | null;
  checked: ReadonlySet<string> | null;
  pending: ReadonlySet<string>;
  khatm: ReadonlyMap<string, KhatmEntry> | null;
  onPick: (s: Student) => void;
}) {
  const t = useT("unified");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [q, setQ] = useState("");
  const n = (x: number) => num(x, locale);

  const all = students.map((s) => ({ s, state: rowState(s, details.get(s.studentId), date) }));
  const recorded = all.filter((r) => r.state !== "left").length;
  const count = (f: Filter) => all.filter((r) => inFilter(r.s, r.state, f)).length;
  const shown = all.filter((r) => inFilter(r.s, r.state, filter) && r.s.name.includes(q.trim()));

  const khatmLabel = (e: KhatmEntry | undefined): string =>
    !e ? "…" : e.kind === "COMPLETE" ? t("khatmComplete") : e.kind === "INSUFFICIENT_DATA" ? t("khatmInsufficient")
      : e.ts ? new Date(e.ts).toLocaleDateString(locale === "ar" ? "ar-SA" : locale, { year: "numeric", month: "short" }) : "—";

  return (
    <aside className={`${c.card} ${c.list}`}>
      <div className={c.listHead}>
        <div className={c.prog}>
          <span>{fill(t("progress"), { n: n(recorded), t: n(all.length) })}</span>
          <span className={c.bar}><i style={{ width: `${all.length ? (recorded / all.length) * 100 : 0}%` }} /></span>
        </div>
        <input className={c.search} type="search" aria-label={t("search")} placeholder={t("search")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className={c.chips}>
          {FILTERS.filter(([f]) => (f !== "SETUP" && f !== "MISSING") || count(f) > 0).map(([f, key]) => (
            <button key={f} type="button" aria-pressed={filter === f} className={`${c.chip} ${filter === f ? c.chipOn : ""}`} onClick={() => setFilter(f)}>
              {t(key)} {n(count(f))}
            </button>
          ))}
        </div>
      </div>
      <div className={c.rows}>
        {shown.map(({ s, state }) => {
          const on = checked ? checked.has(s.studentId) : s.studentId === selected;
          const pts = s.todayPoints ?? 0;
          return (
            <div key={s.studentId} data-testid="student-row" data-student-id={s.studentId}>
              <button type="button" aria-pressed={on} className={`${c.row} ${on ? c.rowOn : ""}`} onClick={() => onPick(s)}>
                <span className={`${c.av} ${state === "done" || (checked && on) ? c.avDone : state === "away" ? c.avOff : ""}`} aria-hidden>
                  {state === "done" || (checked && on) ? "✓" : s.name.trim().charAt(0)}
                </span>
                <span className={c.rowText}>
                  <b>{s.name}</b>
                  <span className={c.meta}>
                    <span data-testid="att-badge" className={`${c.pill} ${state === "away" ? c.pBad : s.attendanceStatus ? c.pOk : ""}`}>
                      {t(s.attendanceStatus ? `att${s.attendanceStatus}` : "notRaised")}
                    </span>
                    {state !== "away" && tasksOf(s, details.get(s.studentId), date).map((x, i) => (
                      <i key={i} title={t(`task${i}`)} className={`${c.dot} ${x.result === true ? c.dotOk : x.result === false ? c.dotNo : ""}`} />
                    ))}
                    {s.setupStatus && !s.setupStatus.isComplete && <span className={`${c.pill} ${c.pBad}`}>{t("badgeSetup")}</span>}
                    {khatm && <span className={c.pill} data-testid="khatm-badge">{khatmLabel(khatm.get(s.studentId))}</span>}
                  </span>
                </span>
                {pending.has(s.studentId)
                  ? <span className={c.pts} aria-label={t("saving")}>…</span>
                  : s.attendanceStatus && s.todayPoints !== undefined && <span className={`${c.pts} ${pts > 0 ? c.pos : pts < 0 ? c.neg : ""}`}>{signed(pts, locale)}</span>}
              </button>
            </div>
          );
        })}
        {shown.length === 0 && <div className={c.empty}>{t(students.length ? "nobody" : "noStudents")}</div>}
      </div>
    </aside>
  );
}
