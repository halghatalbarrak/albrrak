"use client";

import { useEffect } from "react";
import type { HafizReport } from "@/server/muddakir-report";
import type { HafizDayStatus } from "@/server/muddakir-history";
import { Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { fill, fullDate, hijriMonthYear, num, percent } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import j from "../../report/journey.module.css";
import h from "../../_home/home.module.css";
import s from "./hafiz.module.css";
import { ReportLogos } from "@/components/ReportLogos";
import { KhatmCard } from "@/components/Khatm";
import { newestFirst } from "@/lib/date-order";

const TONE: Record<HafizDayStatus, string> = {
  COMPLETE: h.cDone, MADE_UP: h.cMade, SHORTFALL: h.cShort, UNRECORDED: s.blank, PENDING_MAKEUP: s.wait, EXCUSED: h.cExcused, OPEN: h.cOpen,
};
const STATUSES = Object.keys(TONE) as HafizDayStatus[];

/** الطباعة بالألوان الفاتحة مهما كان مظهر الشاشة، ثمّ يعود كما كان. */
function usePrintLight() {
  useEffect(() => {
    const root = document.documentElement;
    let theme: string | null = null;
    const before = () => { theme = root.getAttribute("data-theme"); root.removeAttribute("data-theme"); };
    const after = () => { if (theme !== null) root.setAttribute("data-theme", theme); };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, []);
}

/** تقرير الحافظ كاملاً: من يوم التحاقه إلى اليوم. */
export function HafizReportView({ id }: { id: string }) {
  const t = useT("hafizReport"), td = useDataText();
  const locale = useLocale();
  const { data: r, state, retry } = useLoad<HafizReport>(`/api/muddakir/hafiz/${id}/report`);
  usePrintLight();
  const n = (x: number) => num(x, locale);
  type Key = Parameters<typeof t>[0];
  const f = (key: Key, v: Record<string, string>) => fill(t(key), v);
  const day = (iso: string) => { const d = fullDate(iso, locale); return `${d.hijri} (${d.gregorian})`; };
  const range = ([a, b]: readonly [number, number]) => (a === b ? f("pageOne", { from: n(a) }) : f("pagesRange", { from: n(a), to: n(b) }));

  if (!r) return state === "failed"
    ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>
    : <Skeleton height={320} />;

  const count = (st: HafizDayStatus) => r.days.filter((d) => d.status === st).length;
  const months = new Map<string, HafizReport["days"]>();
  for (const d of newestFirst(r.days, (x) => x.date)) { const k = hijriMonthYear(d.date, locale); months.set(k, [...(months.get(k) ?? []), d]); }
  const { pages, regularity } = r;
  const total = pages.prior.count + pages.learned.count;
  const fact = (label: string, value: string | null) => <div key={label}><dt>{label}</dt><dd>{value ?? <span className={j.missing}>{t("missing")}</span>}</dd></div>;
  const none = <p className={h.empty}>{t("none")}</p>;

  return (
    <div className={`${j.file} ${s.report}`} data-testid="hafiz-report">
      <ReportLogos />
      <h2 style={{ margin: 0, fontSize: 20 }}>{r.name}</h2>
      <div style={{ marginTop: 12 }}><KhatmCard studentId={id} /></div>
      <section>
        <p className={s.period}>{r.enrolledOn ? f("period", { from: day(r.enrolledOn), to: day(r.today) }) : t("missing")}</p>
        <dl className={j.facts}>
          {fact(t("supervisor"), td(r.supervisors.find((x) => !x.to)?.name ?? "") || null)}
          {fact(t("stageL"), r.phase === "MEMORIZE" ? n(r.stage) : t(`ph${r.phase}`))}
          {r.phase === "MEMORIZE" && fact(t("track"), f("trackV", { n: n(r.track) }))}
          {fact(t("direction"), t(r.fromNas ? "fromNas" : "fromBaqarah"))}
          {r.phase === "MEMORIZE" && fact(t("mode"), t(`m${r.mode}`))}
          {pages.next !== null && r.phase === "MEMORIZE" && fact(t("nextPage"), f("pageOne", { from: n(pages.next) }))}
        </dl>
      </section>

      <section data-testid="hafiz-days">
        <h2>{t("daysTitle")}</h2>
        {regularity.total > 0 && <p className={s.lead}>{f("regularity", { pct: percent(Math.round((regularity.done / regularity.total) * 100), locale), n: n(regularity.done), total: n(regularity.total) })}</p>}
        <p className={j.muted}>{t("howRegularity")}</p>
        <div className={h.legend}>{STATUSES.filter((x) => count(x) > 0).map((x) => <span key={x}><i className={`${h.dot} ${TONE[x]}`} />{t(`d${x}`)} {n(count(x))}</span>)}</div>
        {[...months].map(([month, days]) => (
          <div key={month} className={s.month}>
            <h3>{month}</h3>
            <div className={s.days}>{days.map((d) => <i key={d.date} role="img" className={TONE[d.status]} title={`${day(d.date)}: ${t(`d${d.status}`)}`} aria-label={`${day(d.date)}: ${t(`d${d.status}`)}`} />)}</div>
          </div>
        ))}
      </section>

      <section data-testid="hafiz-pages">
        <h2>{t("pagesTitle")}: {f("pagesTotal", { n: n(total) })}</h2>
        <dl className={j.facts}>
          {fact(t("learned"), f("learnedN", { n: n(pages.learned.count) }))}
          {fact(t("prior"), f("learnedN", { n: n(pages.prior.count) }))}
          {fact(t("ribat"), n(pages.ribat))}
          {fact(t("heard"), n(pages.heard))}
          {fact(t("review"), n(pages.review))}
          {fact(t("weak"), n(pages.weak))}
          {fact(t("repErrors"), n(pages.repErrors))}
        </dl>
        <ul className={`${j.rows} ${s.gap}`}>
          {pages.learned.byDay.map((d) => <li key={d.on}><b>{d.ranges.map(range).join(" · ")}</b> <span className={j.muted}>{day(d.on)}</span></li>)}
          {pages.prior.count > 0 && (
            <li data-testid="prior"><b>{t("prior")}: {pages.prior.ranges.map(range).join(" · ")}</b><br /><span className={j.muted}>{f("priorNote", { n: n(pages.prior.count) })}</span></li>
          )}
        </ul>
      </section>

      {r.ward && (
        <section>
          <h2>{t("wardTitle")}</h2>
          <dl className={j.facts}>{r.phase === "TATHBIT" && fact(t("degree"), n(r.ward.degree))}{fact(t("dailyJuz"), n(r.ward.dailyJuz))}{fact(t("khatmat"), n(r.ward.khatmat))}</dl>
          <ul className={`${j.rows} ${s.gap}`}>{r.ward.raises.map((x, i) => <li key={i}>{f("raise", { a: n(x.from), b: n(x.to) })} <span className={j.muted}>{day(x.on)}</span></li>)}</ul>
        </section>
      )}

      <section>
        <h2>{t("recTitle")}</h2>
        {r.recitations.length === 0 ? none : (
          <ul className={j.rows}>
            {r.recitations.map((x) => (
              <li key={x.id}>
                <b>{f(`r${x.kind}`, { n: n(x.stage) })}</b> <span className={x.passed ? j.good : j.bad}>{t(x.passed ? "passed" : "failed")}</span><br />
                <span className={j.muted}>{x.on ? [day(x.on), x.examiner && f("examiner", { name: td(x.examiner) })].filter(Boolean).join(" · ") : t("legacy")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>{t("errorsTitle")}</h2>
        <p className={s.lead}>{f("errorsSum", { open: n(r.errors.open.length), done: n(r.errors.resolved) })}</p>
        <ul className={j.rows}>{r.errors.open.map((e, i) => <li key={i}><b>{f("errorAt", { page: n(e.page), line: n(e.line) })}</b> <span className={j.muted}>{t(`s${e.source}`)} · {day(e.on)}</span></li>)}</ul>
      </section>

      <section>
        <h2>{t("weeksTitle")}</h2>
        {r.weeks.length === 0 ? none : (
          <ul className={j.rows}>{r.weeks.map((w) => <li key={w.from}><b>{f("weekFrom", { date: day(w.from) })}</b><br /><span className={j.muted}>{f("weekHeard", { n: n(w.heard) })} · </span><span className={w.confirmed ? j.good : j.muted}>{t(w.confirmed ? "weekOk" : "weekNo")}</span>{w.attendance && <span className={w.attendance === "ABSENT" ? j.bad : j.muted}> · {t(`met${w.attendance}`)}</span>}</li>)}</ul>
        )}
      </section>

      <section>
        <h2>{t("supTitle")}</h2>
        {r.supervisors.length === 0 ? none : (
          <ul className={j.rows}>{r.supervisors.map((x, i) => <li key={i}><b>{td(x.name)}</b><br /><span className={j.muted}>{x.to ? f("supSpan", { from: day(x.from), to: day(x.to) }) : f("supNow", { from: day(x.from) })}</span></li>)}</ul>
        )}
      </section>
    </div>
  );
}
