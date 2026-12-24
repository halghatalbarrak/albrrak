"use client";

import { Fragment, useState, type ReactNode } from "react";
import type { JourneyDay, JourneyMonth, JourneySummary } from "@/server/student-journey";
import { Skeleton } from "@/components/ui";
import { RecordTiles, useRecordMarks } from "@/components/RecordMarks";
import m from "@/components/ui/manage.module.css";
import { formatAyah } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";
import { fill, fullDate, hijriDayMonth, hijriMonthYear, num, weekday } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";
import s from "./student-record.module.css";

const TOTALS: [keyof JourneySummary, string][] = [
  ["present", "sPresent"], ["late", "sLate"], ["absent", "sAbsent"], ["excused", "sExcused"], ["left", "sLeft"], ["unrecorded", "sUnrecorded"],
  ["mastered", "sMastered"], ["notMastered", "sNotMastered"], ["points", "sPoints"],
];

const dayOf = (hijri: string) => { const x = /\d+|[٠-٩]+/.exec(hijri); return x ? x[0] : ""; };

/** أيّامٌ مجموعةٌ بأسابيعها (الأحد أوّل الأسبوع)، بترتيبها. */
export function byWeek<T extends { date: string }>(days: T[]): T[][] {
  const weeks = new Map<number, T[]>();
  for (const d of days) {
    const n = Date.parse(`${d.date}T00:00:00Z`) / 86_400_000;
    const sunday = n - new Date(n * 86_400_000).getUTCDay();
    weeks.set(sunday, [...(weeks.get(sunday) ?? []), d]);
  }
  return [...weeks.values()];
}

/**
 * سجلّ المتابعة اليوميّ للطالب — مكوّنٌ واحدٌ للطالب ووليّه ومعلّمه، شهراً هجريّاً في كلّ مرّة.
 * سطرٌ لكلّ يوم، والتفاصيل تُفتح تحته. `staff`: مجاميع الشهر الكاملة للمعلّم والإدارة.
 */
export function StudentRecord({ src, staff }: { src: string; staff?: boolean }) {
  const t = useT("journey"), tu = useT("unified");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [at, setAt] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const { none, mark, markOrNone, ...cell } = useRecordMarks();
  const { data, state, retry } = useLoad<JourneyMonth>(`${src}?month=${at}`);

  if (state === "failed") return <p className={m.error} style={{ margin: 0 }}>{t("loadFailed")} <button type="button" className={m.btn} onClick={retry}>{t("retry")}</button></p>;
  if (!data) return <Skeleton height={200} />;

  const go = (day: string) => { setOpen(null); setAt(day); };
  const attendance = (d: JourneyDay): ReactNode => (!d.attendance && d.holiday ? <span className={s.none}>{t("holiday")}</span> : cell.attendance(d.attendance));
  const lesson = (d: JourneyDay): ReactNode =>
    d.lesson?.mastered != null ? mark(d.lesson.mastered) : d.deferred ? <span className={s.mid}>{t("deferred")}</span> : none;
  const murajaah = (d: JourneyDay): ReactNode => cell.murajaah(d.murajaah?.done ?? null, d.murajaah?.count ?? null);

  /** ما لا يتّسع له السطر. */
  const details = (d: JourneyDay): string[] => {
    const range = d.lesson && (d.lesson.range ? formatAyah(...d.lesson.range) : d.lesson.name);
    const digits = (x: string) => (locale === "ar" ? x : x.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)));
    return [
      d.holiday,
      range && fill(t("range"), { x: digits(range) }),
      d.lesson?.attempts != null && fill(t("attempts"), { n: n(d.lesson.attempts) }),
      d.lateMinutes !== null && fill(tu("lateFor"), { n: n(d.lateMinutes) }),
      d.tarseekhGrade && fill(t("tarseekhGrade"), { x: tu(`grade${d.tarseekhGrade}`) }),
      d.murajaahGrade && fill(t("murajaahGrade"), { x: tu(`grade${d.murajaahGrade}`) }),
      d.errors > 0 && fill(t("recallErrors"), { n: n(d.errors) }),
      d.note && fill(t("note"), { x: d.note }),
    ].filter((x): x is string => !!x);
  };

  const sum = data.summary;
  const attended = sum.present + sum.late;
  const recorded = attended + sum.absent + sum.excused + sum.left;
  const dayNumber = (iso: string) => dayOf(hijriDayMonth(iso, locale));
  const loading = state === "loading";

  return (
    <section className={s.record} data-testid="student-month" aria-busy={loading} style={{ opacity: loading ? 0.6 : 1 }}>
      <div className={s.month}>
        <button type="button" className={m.btn} aria-label={t("prevMonth")} disabled={loading} onClick={() => go(data.prev)}>{locale === "ar" ? "→" : "←"}</button>
        <h2 aria-live="polite">{hijriMonthYear(data.first, locale)}</h2>
        <button type="button" className={m.btn} aria-label={t("nextMonth")} disabled={!data.next || loading} onClick={() => go(data.next!)}>{locale === "ar" ? "←" : "→"}</button>
      </div>

      <RecordTiles testId="month-summary" items={[
        [t("sumAttendance"), recorded ? fill(t("ofDays"), { n: n(attended), total: n(recorded) }) : "—"],
        [t("sumTarseekh"), n(sum.tarseekh)],
        [t("sumMurajaah"), n(sum.murajaah)],
      ]} />

      {data.days.length === 0 ? <p className={s.none}>{t("noDays")}</p> : (
        <>
          <table className={s.days}>
            <thead><tr>{([["day", "day"], ["attendance", "colAttendance"], ["lesson", "lesson"], ["tarseekh", "colTarseekh"], ["murajaah", "colMurajaah"]] as const).map(([k, short]) => <th key={k} scope="col" aria-label={t(k)}>{t(short)}</th>)}</tr></thead>
            {byWeek(data.days).map((week) => {
              const from = week[week.length - 1].date, to = week[0].date;
              return (
                <tbody key={from} data-testid="journey-week">
                  <tr className={s.week}><th colSpan={5} scope="rowgroup">{from === to ? hijriDayMonth(to, locale) : hijriDayMonth(to, locale).replace(dayNumber(to), `${dayNumber(from)} – ${dayNumber(to)}`)}</th></tr>
                  {week.map((d) => {
                    const more = details(d), on = open === d.date;
                    return (
                      <Fragment key={d.date}>
                        <tr data-testid="journey-day" className={more.length ? s.tap : undefined} onClick={more.length ? () => setOpen(on ? null : d.date) : undefined}>
                          <th scope="row">
                            {more.length ? (
                              <button type="button" aria-expanded={on}>{weekday(d.date, locale, locale === "ar" ? "long" : "short")} <bdi>{dayNumber(d.date)}</bdi></button>
                            ) : <>{weekday(d.date, locale, locale === "ar" ? "long" : "short")} <bdi>{dayNumber(d.date)}</bdi></>}
                          </th>
                          <td>{attendance(d)}</td>
                          <td>{lesson(d)}</td>
                          <td>{markOrNone(d.tarseekh)}</td>
                          <td>{murajaah(d)}</td>
                        </tr>
                        {on && (
                          <tr className={s.more} data-testid="journey-details">
                            <td colSpan={5}><span>{fullDate(d.date, locale).hijri}</span>{more.map((x) => <span key={x}>{x}</span>)}</td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
          <p className={s.key}>{t("key")}</p>
        </>
      )}

      {staff && (
        <details className={s.totals}>
          <summary>{t("monthTotals")}</summary>
          <dl>{TOTALS.map(([key, label]) => <div key={key}><dt>{t(label)}</dt><dd><bdi>{n(sum[key])}</bdi></dd></div>)}</dl>
        </details>
      )}
    </section>
  );
}
