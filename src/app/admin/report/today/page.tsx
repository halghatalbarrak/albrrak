"use client";

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { useRecordMarks } from "@/components/RecordMarks";
import { KhatmCard, KhatmLine } from "@/components/Khatm";
import { StudentRecord } from "@/components/StudentRecord";
import { NoClassNotice } from "@/components/NoClassNotice";
import rec from "@/components/student-record.module.css";
import { AppShell, Card, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { isClassDay } from "@/lib/circle-days";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import type { NoClass } from "@/server/class-days";
import type { CircleDay, CirclesDayReport, MuddakirDailyReport, StudentDailyReport } from "@/server/report-daily";
import j from "../journey.module.css";
import s from "./today.module.css";

type DailyReport = CirclesDayReport | StudentDailyReport | MuddakirDailyReport | { kind: "none"; date: string; noClass?: NoClass };

/** جدول يومٍ واحدٍ بهيئة السجلّ اليوميّ: سطرٌ لكلّ اسم، بلا تمريرٍ أفقيّ. */
function DayTable({ head, rows }: { head: string[]; rows: { key: string; name: string; cells: ReactNode[]; khatmOf?: string }[] }) {
  return (
    <table className={`${rec.days} ${s.table}`}>
      <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => (
        <Fragment key={r.key}>
          <tr><th scope="row" className={rec.wrapName}>{r.name}</th>{r.cells.map((x, i) => <td key={i}>{x}</td>)}</tr>
          {r.khatmOf && <tr className={s.khatm}><td colSpan={head.length}><KhatmLine studentId={r.khatmOf} /></td></tr>}
        </Fragment>
      ))}</tbody>
    </table>
  );
}

/** الأربعة لحلقة: كلٌّ منها «س من ص»، وص طلاب الحلقة. */
function useFour() {
  const t = useT("todayCircles");
  const locale = useLocale();
  return (x: CircleDay): [label: string, value: string][] =>
    ([["attendance", x.attended], ["hifz", x.mastered], ["tarseekh", x.tarseekh], ["murajaah", x.murajaah]] as const)
      .map(([key, n]) => [t(key), fill(t("of"), { n: num(n, locale), total: num(x.total, locale) })]);
}

function CircleCard({ circle, isToday, onOpen }: { circle: CircleDay; isToday: boolean; onOpen: () => void }) {
  const t = useT("todayCircles");
  const four = useFour();
  return (
    <button type="button" className={s.circle} data-testid="circle-card" onClick={onOpen}>
      <span className={s.top}><b>{circle.circleName}</b>{!circle.uploaded && <span className={`${c.badge} ${c.warn}`}>{t(isToday ? "notUploadedToday" : "notUploaded")}</span>}</span>
      {circle.uploaded && <span className={s.four}>{four(circle).map(([label, value]) => <span key={label}><small>{label}</small><b>{value}</b></span>)}</span>}
    </button>
  );
}

function CircleStudents({ circle }: { circle: CircleDay }) {
  const t = useT("todayCircles");
  const { markOrNone, attendance, murajaah } = useRecordMarks();
  return (
    <DayTable head={[t("student"), t("attendance"), t("hifz"), t("tarseekh"), t("murajaah")]}
      rows={circle.students.map((x) => ({
        key: x.studentId, name: x.name, khatmOf: x.studentId,
        cells: [attendance(x.attendanceStatus), markOrNone(x.hifzMastered), markOrNone(x.tarseekhDone), murajaah(x.murajaahDone, x.murajaahCount)],
      }))} />
  );
}

/** الطالب: نقاط يومه، ثم سجلّه اليوميّ نفسه الذي في صفحته. */
function StudentReportView({ report }: { report: StudentDailyReport }) {
  const t = useT("todayCircles");
  const locale = useLocale();
  return <Card><KhatmCard studentId="me" /><p style={{ margin: "0 0 12px" }}><b>{fill(t("myPoints"), { n: num(report.pointsToday, locale) })}</b></p><StudentRecord src="/api/me/record" /></Card>;
}

function MuddakirReportView({ report }: { report: MuddakirDailyReport }) {
  const t = useT("todayCircles");
  const locale = useLocale();
  const { none, markOrNone } = useRecordMarks();
  return (
    <Card>
      <div className={s.top}><b>{t("muddakirTitle")}</b><span className={c.sub}>{fill(t("muddakirCompleted"), { n: num(report.completed, locale), total: num(report.total, locale) })}</span></div>
      <DayTable head={[t("student"), t("newPages"), t("ribat"), t("review")]}
        rows={report.rows.map((r) => ({ key: r.studentId, name: r.name, khatmOf: r.studentId, cells: [r.newPages ? <bdi key="p">{r.newPages.replace(/\d+/g, (x) => num(Number(x), locale))}</bdi> : none, markOrNone(r.ribatDone), markOrNone(r.reviewDone)] }))} />
    </Card>
  );
}

/** «حلقات اليوم»: بطاقةٌ لكلّ حلقة، والضغط عليها يفتح طلابها. الخادم يقرّر ما يراه كلّ دور. */
export default function TodayCirclesPage() {
  const { me } = useMe();
  const nav = useT("nav"), t = useT("todayCircles"), tj = useT("journey");
  const locale = useLocale();
  const four = useFour();
  const today = makkahDayDate(new Date());
  const [date, setDate] = useState(today);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [failed, setFailed] = useState(false);
  const { id, open, close } = useOpenInUrl("circle");
  useListPlace(!!id);

  const load = useCallback(async (d: string) => {
    setReport(null); setFailed(false);
    const res = await apiFetch(`/api/report/daily${d === today ? "" : `?date=${d}`}`).catch(() => null);
    if (res?.ok) setReport((await res.json()) as DailyReport);
    else setFailed(true);
  }, [today]);
  useEffect(() => { void load(date); }, [date, load]);

  // الجمعة والسبت ليسا من أيّام الحلقات فيُتخطّيان، إلا لمشرف مُدّكِر.
  const everyDay = report?.kind === "muddakir";
  const move = (step: 1 | -1) => {
    let d = addDays(date, step);
    while (!everyDay && d < today && !isClassDay(d)) d = addDays(d, step);
    setDate(d);
  };
  const isToday = date === today;
  const circle = id && report?.kind === "circles" ? report.circles.find((x) => x.circleId === id) : null;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/report/today" title={nav("tabTodayCircles")}
      crumbs={[{ label: nav("home"), href: "/" }, { label: nav("tabTodayCircles") }]}>
      {circle && (
        <header className={j.bar} data-testid="circle-page">
          <button type="button" className={c.btn} onClick={close}>{tj("back")}</button>
          <h2>{circle.circleName}</h2>
        </header>
      )}
      <div className={s.nav}>
        <button type="button" className={c.btn} onClick={() => move(-1)}>{t("prevDay")}</button>
        <span>{isToday ? t("today") : bothCalendars(date, locale)}</span>
        <button type="button" className={c.btn} disabled={isToday} onClick={() => move(1)}>{t("nextDay")}</button>
      </div>

      {failed && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load(date)}>{t("retry")}</button></p>}
      {!report && !failed && <Skeleton height={240} />}
      {report?.kind === "student" && <StudentReportView report={report} />}
      {report?.kind === "muddakir" && <MuddakirReportView report={report} />}
      {report?.kind === "none" && (report.noClass ? <NoClassNotice noClass={report.noClass} /> : <p className={c.empty}>{t("noReport")}</p>)}
      {report?.kind === "circles" && (circle ? (
        <Card>
          {circle.uploaded ? <div className={s.four}>{four(circle).map(([label, value]) => <span key={label}><small>{label}</small><b>{value}</b></span>)}</div> : <p className={c.note}>{t(isToday ? "notUploadedToday" : "notUploaded")}</p>}
          <CircleStudents circle={circle} />
          <p className={rec.key}>{tj("key")}</p>
        </Card>
      ) : report.circles.length === 0 ? <p className={c.empty}>{t("noCircles")}</p> : (
        <div className={s.circles}>{report.circles.map((x) => <CircleCard key={x.circleId} circle={x} isToday={isToday} onOpen={() => open(x.circleId)} />)}</div>
      ))}
    </AppShell>
  );
}
