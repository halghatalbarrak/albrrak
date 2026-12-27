"use client";

import { useState } from "react";
import Link from "next/link";
import type { HafizJourney } from "@/server/hafiz-follow";
import { MasteryNotes } from "@/components/MasteryNotes";
import { Skeleton } from "@/components/ui";
import { Arrow } from "@/components/ui/Arrow";
import c from "@/components/ui/manage.module.css";
import { counted } from "@/i18n/plural";
import { spanText } from "@/i18n/span";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { chartOrder } from "@/lib/date-order";
import { commitment, countOf, hijriMonths, kindOf, levelOf, marksOf, PERIODS, streakOf, type Period } from "@/lib/hafiz-follow";
import { addDays, hijriParts } from "@/lib/hijri-month";
import { fill, fullDate, hijriDayMonth, hijriMonthYear, num, percent, weekday } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { Legend, LEVEL_CLASS, Periods } from "./_parts";
import s from "./follow.module.css";

const days = (n: number) => ({ years: 0, months: 0, days: n });
const NOTE = { new: "lnew", excused: "lexcused" } as const;

/** «مسيرة الحافظ»: التزامه في المدّة، وتقويمه الهجريّ يوماً بيوم، وأشهره، ومراجعته، ويومه القرآنيّ. */
export function Journey({ id, period, setPeriod, onBack }: { id: string; period: Period; setPeriod: (p: Period) => void; onBack: () => void }) {
  const t = useT("hafizFollow"), tr = useT("reports"), td = useDataText(), locale = useLocale();
  const { data: h, state, retry } = useLoad<HafizJourney>(`/api/muddakir/follow/${id}`);
  const [back, setBack] = useState(0);
  const n = (x: number) => num(x, locale);
  const bar = (
    <div className={s.bar}>
      <button type="button" className={c.btn} onClick={onBack}>{t("back")}</button>
      {h?.report && <Link className={c.btn} href={`/admin/muddakir/overview?hafiz=${h.studentId}`}>{t("fullReport")}</Link>}
    </div>
  );
  if (!h) return (
    <div className={s.page}>{bar}{state === "failed"
      ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>
      : <Skeleton height={420} />}</div>
  );

  const { days: length, months: wanted } = PERIODS[period];
  const marks = h.marks.slice(0, length), review = h.review.slice(0, length), from = addDays(h.today, 1 - length);
  const { pct } = commitment(marks), level = levelOf(marks), streak = streakOf(h.marks);
  const learned = h.learned.filter((d) => d >= from).length;
  const reviewed = countOf(review, "done"), toReview = reviewed + countOf(review, "none");
  // اليوم القرآنيّ مرّة أو مرّتان في الفصل، فلا يُقصر على المدّة.
  const quran = h.quranDays, heard = quran.filter((d) => d.juz > 0), last = quran.find((d) => d.level);
  const juz = heard.reduce((a, d) => a + d.juz, 0), errors = heard.reduce((a, d) => a + d.errors, 0);

  const months = hijriMonths(h.today, h.joined);
  const month = months[Math.min(back, months.length - 1)]!;
  const cells = marksOf(h.marks, h.today, month);
  const bars = chartOrder(months.slice(0, Math.max(3, wanted)).map((m) => ({ first: m[0]!, pct: commitment(marksOf(h.marks, h.today, m)).pct })), (m) => m.first);
  const fact = (label: string, value: string | null, none = t("nothing")) => <div key={label}><dt>{label}</dt><dd className={value === null ? s.nothing : undefined}>{value ?? none}</dd></div>;

  return (
    <div className={s.page} data-testid="journey">
      {bar}
      <header className={s.top}>
        <h2>{h.name}</h2>
        <p className={s.sub}>
          {h.supervisorName ? fill(t("supervisor"), { name: td(h.supervisorName) }) : t("noSupervisor")}
          {" · "}{h.memorizing ? fill(t("track"), { faces: counted(h.track, "faceOf", locale) }) : t("reviewing")}
          {h.paused && ` · ${t("sPaused")}`}
        </p>
        <Periods value={period} onChange={setPeriod} />
      </header>

      <div className={s.tiles}>
        <div className={s.tile} data-testid="commitment"><b className={LEVEL_CLASS[level]}>{level === "new" || level === "excused" ? t(NOTE[level]) : percent(pct, locale)}</b>{t("commitment")}</div>
        <div className={s.tile} data-testid="learned"><b>{n(learned)}</b>{counted(learned, "faceLearned", locale)}</div>
        <div className={s.tile} data-testid="streak"><b>{n(streak)}</b>{counted(streak, "dayInRow", locale)}</div>
      </div>

      <section className={s.box}>
        <div className={s.monthHead}>
          <h3>{fill(t("dayByDay"), { month: hijriMonthYear(month[0]!, locale) })}</h3>
          <div>
            <button type="button" aria-label={t("olderMonth")} disabled={back >= months.length - 1} onClick={() => setBack(back + 1)}><Arrow back /></button>
            <button type="button" aria-label={t("newerMonth")} disabled={back === 0} onClick={() => setBack(back - 1)}><Arrow /></button>
          </div>
        </div>
        <div className={s.cal} data-testid="calendar">
          {Array.from({ length: 7 }, (_, i) => <span key={i}>{weekday(addDays("2026-01-04", i), locale, "short").replace(/^ال/, "")}</span>)}
          {month.map((d, i) => {
            const future = d > h.today, kind = kindOf(cells[i]);
            const label = `${fullDate(d, locale).hijri}${future ? "" : `: ${t(kind)}`}`;
            return <i key={d} role="img" aria-label={label} title={label} data-kind={future ? "future" : kind} className={future ? s.future : s[kind]} style={i === 0 ? { gridColumnStart: new Date(`${d}T00:00:00Z`).getUTCDay() + 1 } : undefined}>{n(hijriParts(d).day)}</i>;
          })}
        </div>
        <p className={s.sub}>{fill(t("joined"), { date: fullDate(h.joined, locale).hijri })}</p>
      </section>
      <Legend />

      <section className={s.box}>
        <h3>{fill(t("months"), { months: spanText({ years: 0, months: Math.max(3, wanted), days: 0 }, locale, "OBL") })}</h3>
        <ul className={s.bars} data-testid="months">
          {bars.map((m) => (
            <li key={m.first}><b>{percent(m.pct, locale)}</b><i style={{ height: `${(m.pct ?? 0) * 0.6}%` }} /><span>{hijriMonthYear(m.first, locale).replace(/\s\d+$/, "")}</span></li>
          ))}
        </ul>
      </section>

      <section className={s.box}>
        <dl className={s.facts}>
          {fact(t("review"), toReview ? fill(t("reviewV"), { n: n(reviewed), days: spanText(days(toReview), locale, "OBL") }) : null)}
        </dl>
      </section>

      <section className={s.box} data-testid="quran-day">
        <h3>{t("quranDay")}</h3>
        <p className={s.sub}>{t("quranDayWhen")}</p>
        <dl className={s.facts}>
          {fact(t("attendance"), quran.length ? fill(t("quranDayV"), { n: n(quran.filter((d) => d.attended).length), total: n(quran.length) }) : null, t("noQuranDay"))}
          {last && fact(fill(t("lastQuranDay"), { date: hijriDayMonth(last.on, locale) }), tr(last.level!))}
          {juz > 0 && fact(t("errors"), (errors / juz).toFixed(1))}
        </dl>
        <MasteryNotes limits={h.limits} />
      </section>
    </div>
  );
}
