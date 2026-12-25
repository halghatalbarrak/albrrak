"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AttendanceStatus } from "@prisma/client";
import type { CirclePeriod, Period, PeriodRate, PeriodStudent } from "@/server/circle-period";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { splitDisplayName } from "@/lib/display-name";
import { hijriParts } from "@/lib/hijri-month";
import { fill, fullDate, hijriDayMonth, num, percent, weekday } from "@/lib/ui-format";
import { useSide } from "@/lib/useAdminMode";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import { useLocale, useT } from "@/i18n/useT";
import s from "./period.module.css";

const PERIODS = ["week", "month", "quarter"] as const satisfies readonly Period[];
type Mark = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED" | "LEFT";
const MARK: Record<AttendanceStatus, Mark> = {
  PRESENT: "PRESENT", LEFT_EARLY: "PRESENT", LATE: "LATE", ABSENT_UNEXCUSED: "ABSENT",
  ABSENT_EXCUSED: "EXCUSED", PRE_EXCUSED: "EXCUSED", LEFT_NO_PERMISSION: "LEFT",
};
const MARKS: Mark[] = ["PRESENT", "ABSENT", "EXCUSED", "LATE", "LEFT"];
const attended = (x: AttendanceStatus | null) => x !== null && ["PRESENT", "LATE"].includes(MARK[x]);
const COLUMNS = ["attendance", "hifz", "tarseekh", "murajaah"] as const;
type Column = (typeof COLUMNS)[number];
const LOW = 60;
/** أوّل الأسبوع (الأحد) الذي فيه اليوم. */
const weekOf = (d: string) => Math.floor((Date.parse(d) / 86_400_000 + 4) / 7);

/** تقرير الطالب في جانبه. */
const useReport = () => { const { side } = useSide(); return (id: string) => `${side === "muddakir" ? "/admin/muddakir/journey" : "/admin/report"}?student=${id}`; };

/** استعراض الحلقة خلال مدّة. الاختيار في الرابط، فالرجوع من تقرير الطالب يعيد إلى المكان نفسه. */
export default function CirclePeriodPage() {
  const { me } = useMe();
  const { base } = useSide();
  const t = useT("circlePeriod");
  const [pick, setPick] = useState<{ circle: string; period: Period; done: boolean } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setPick({ circle: q.get("circle") ?? "", period: PERIODS.find((p) => p === q.get("period")) ?? "month", done: q.get("tab") === "done" });
  }, []);
  const choose = (next: Partial<NonNullable<typeof pick>>) => {
    const v = { ...pick!, ...next };
    setPick(v);
    window.history.replaceState(null, "", `?${new URLSearchParams({ circle: v.circle, period: v.period, ...(v.done ? { tab: "done" } : {}) })}`);
  };
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={`${base}/attendance/period`} title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbCircles") }, { label: t("title") }]}>
      {pick ? <Review pick={pick} choose={choose} /> : <Skeleton height={320} />}
    </AppShell>
  );
}

function Review({ pick, choose }: { pick: { circle: string; period: Period; done: boolean }; choose: (x: Partial<{ circle: string; period: Period; done: boolean }>) => void }) {
  const t = useT("circlePeriod");
  const locale = useLocale();
  const { and: sideAnd } = useSide();
  const { data, state, retry } = useLoad<CirclePeriod>(`/api/attendance/period?${new URLSearchParams({ circle: pick.circle, period: pick.period })}${sideAnd}`);
  const total = data?.students.reduce((a, x) => ({ done: a.done + x.attendance.done, of: a.of + x.attendance.of }), { done: 0, of: 0 });

  return (
    <div aria-busy={state === "loading"} data-testid="circle-period">
      <div className={s.pick}>
        <select aria-label={t("circle")} value={pick.circle || data?.circleId || ""} onChange={(e) => choose({ circle: e.target.value })}>
          {data?.circles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className={s.seg} role="group" aria-label={t("period")}>
          {PERIODS.map((p) => <button key={p} type="button" aria-pressed={pick.period === p} onClick={() => choose({ period: p })}>{t(p)}</button>)}
        </div>
      </div>
      <div className={s.tabs} role="tablist">
        {([false, true] as const).map((done) => (
          <button key={String(done)} type="button" role="tab" aria-selected={pick.done === done} onClick={() => choose({ done })}>{t(done ? "tabDone" : "tabAttendance")}</button>
        ))}
      </div>
      {state === "failed" && <p className={m.error} role="alert">{t("loadFailed")} <button type="button" className={m.btn} onClick={retry}>{t("retry")}</button></p>}
      {!data && state === "loading" && <Skeleton height={320} />}
      {data && (
        <div style={{ opacity: state === "loading" ? 0.55 : 1 }}>
          {!data.circleId ? <p className={m.empty}>{t("noCircles")}</p>
            : !data.students.length ? <p className={m.empty}>{t("noStudents")}</p>
              : !data.days.length ? <p className={m.empty}>{t("noDays")}</p>
                : pick.done ? <Achievement students={data.students} />
                  : (
                    <>
                      <p className={s.total} data-testid="period-total">
                        <span>{fill(t("total"), { n: num(total!.done, locale), total: num(total!.of, locale) })}</span>
                        <b>{percent(total!.of ? Math.round((total!.done / total!.of) * 100) : null, locale)}</b>
                      </p>
                      <Attendance data={data} wide={pick.period === "quarter"} />
                    </>
                  )}
        </div>
      )}
    </div>
  );
}

function Attendance({ data, wide }: { data: CirclePeriod; wide: boolean }) {
  const reportOf = useReport();
  const t = useT("circlePeriod");
  const locale = useLocale();
  const [open, setOpen] = useState<number | null>(null);
  const { days, students } = data;
  const long = (d: string) => `${weekday(d, locale)} ${hijriDayMonth(d, locale)}`;
  const weeks: { from: string; n: number }[] = [];
  days.forEach((d, i) => {
    if (i && weekOf(d) === weekOf(days[i - 1])) { weeks[weeks.length - 1].n++; weeks[weeks.length - 1].from = d; }
    else weeks.push({ from: d, n: 1 });
  });
  const edge = (i: number) => (i > 0 && weekOf(days[i]) !== weekOf(days[i - 1]) ? s.edge : undefined);
  const present = days.map((_, i) => students.filter((x) => attended(x.marks[i])).length);
  const recorded = days.map((_, i) => students.some((x) => x.marks[i] !== null));

  return (
    <>
      <div className={s.legend} aria-hidden="true">{MARKS.map((k) => <span key={k}><i className={`${s.mark} ${s[k]}`}>{k === "PRESENT" ? "" : t(`m${k}`)}</i>{t(`s${k}`)}</span>)}</div>
      <div className={`${s.box} ${wide ? s.wide : ""}`}>
        <table className={s.grid} data-testid="period-grid">
          <thead>
            <tr>
              <th className={s.name} rowSpan={2} scope="col">{t("student")}</th>
              {weeks.map((w, i) => <th key={w.from} colSpan={w.n} scope="colgroup" className={i ? s.edge : undefined}><span className={s.week}>{w.n > 3 ? hijriDayMonth(w.from, locale) : ""}</span></th>)}
              <th className={s.sum} rowSpan={2} scope="col">{t("daysPresent")}</th>
            </tr>
            <tr>
              {days.map((d, i) => (
                <th key={d} scope="col" className={edge(i)} aria-current={d === data.today ? "date" : undefined}>
                  <button type="button" aria-label={fill(t("openDay"), { day: long(d) })} onClick={() => setOpen(i)}>{weekday(d, locale, "narrow")}<br />{num(hijriParts(d).day, locale)}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {students.map((x) => (
              <tr key={x.id} data-testid="period-row">
                <th className={s.name} scope="row"><Link href={reportOf(x.id)}>{splitDisplayName(x.name).display}</Link></th>
                {x.marks.map((k, i) => (
                  <td key={days[i]} className={edge(i)} onClick={() => setOpen(i)}>
                    <i role="img" className={`${s.mark} ${k ? s[MARK[k]] : ""}`} title={`${long(days[i])}: ${t(k ? `s${MARK[k]}` : "sNONE")}`} aria-label={`${long(days[i])}: ${t(k ? `s${MARK[k]}` : "sNONE")}`}>{k && MARK[k] !== "PRESENT" ? t(`m${MARK[k]}`) : ""}</i>
                  </td>
                ))}
                <td className={s.sum}>{num(x.attendance.done, locale)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr data-testid="period-foot">
              <th className={s.name} scope="row">{t("presentRow")}</th>
              {days.map((d, i) => <td key={d} className={edge(i)}>{recorded[i] ? num(present[i], locale) : ""}</td>)}
              <td className={s.sum}>{num(present.reduce((a, b) => a + b, 0), locale)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className={s.hint}>{t("hint")}</p>
      {open !== null && <Day data={data} at={open} go={setOpen} />}
    </>
  );
}

function Day({ data, at, go }: { data: CirclePeriod; at: number; go: (i: number | null) => void }) {
  const reportOf = useReport();
  const t = useT("circlePeriod");
  const locale = useLocale();
  const { hijri, gregorian } = fullDate(data.days[at], locale);
  const groups = (["PRESENT", "ABSENT", "EXCUSED", "LEFT", "NONE"] as const).map((g) => ({
    g, rows: data.students.filter((x) => {
      const k = x.marks[at];
      return g === "NONE" ? k === null : g === "PRESENT" ? attended(k) : k !== null && MARK[k] === g;
    }),
  })).filter((x) => x.rows.length || x.g === "PRESENT" || x.g === "ABSENT");
  return (
    <Modal open onClose={() => go(null)} title={hijri} footer={
      <div className={m.acts}>
        <button type="button" className={m.btn} disabled={at === data.days.length - 1} onClick={() => go(at + 1)}>{t("older")}</button>
        <button type="button" className={m.btn} disabled={at === 0} onClick={() => go(at - 1)}>{t("newer")}</button>
        <button type="button" className={m.btnPrimary} onClick={() => go(null)}>{t("close")}</button>
      </div>
    }>
      <p className={m.sub} style={{ marginTop: 0 }}>{gregorian}</p>
      {groups.map(({ g, rows }) => (
        <section key={g} data-testid={`day-${g}`} className={s.group}>
          <h3>{t(`g${g}`)} <span className={m.sub}>{num(rows.length, locale)}</span></h3>
          <ul>{rows.map((x) => <li key={x.id}><Link href={reportOf(x.id)}>{x.name}</Link>{x.marks[at] === "LATE" && <span className={m.sub}> · {t("sLATE")}</span>}</li>)}</ul>
        </section>
      ))}
    </Modal>
  );
}

function Achievement({ students }: { students: PeriodStudent[] }) {
  const reportOf = useReport();
  const t = useT("circlePeriod");
  const locale = useLocale();
  const [sort, setSort] = useState<{ by: Column | "name"; down: boolean }>({ by: "name", down: false });
  const label = (c: Column) => t(c === "attendance" ? "tabAttendance" : c);
  const { by, down } = sort;
  const rows = [...students].sort((a, b) => {
    if (by === "name") return a.name.localeCompare(b.name, "ar") * (down ? -1 : 1);
    const x = a[by].pct, y = b[by].pct;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // من لا نسبة له آخراً دائماً
    return (x - y) * (down ? -1 : 1);
  });
  const head = (c: Column | "name", text: string) => (
    <th key={c} scope="col" className={c === "name" ? s.who : undefined} aria-sort={by !== c ? "none" : down ? "descending" : "ascending"}>
      <button type="button" aria-label={fill(t("sortBy"), { x: text })} onClick={() => setSort({ by: c, down: by === c ? !down : c !== "name" })}>{text}<span aria-hidden="true">{by === c ? (down ? "↓" : "↑") : ""}</span></button>
    </th>
  );
  const cell = (r: PeriodRate) => (
    <><b className={r.pct !== null && r.pct < LOW ? s.low : undefined}>{percent(r.pct, locale)}</b>{r.pct !== null && <small><bdi>{num(r.done, locale)}/{num(r.of, locale)}</bdi></small>}</>
  );
  return (
    <>
      <table className={s.done} data-testid="period-done">
        <thead><tr>{head("name", t("student"))}{COLUMNS.map((c) => head(c, label(c)))}</tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id}>
              <th scope="row" className={s.who}><Link href={reportOf(x.id)}>{splitDisplayName(x.name).display}</Link></th>
              {COLUMNS.map((c) => <td key={c}>{cell(x[c])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className={s.hint}>{t("doneHint")}</p>
    </>
  );
}
