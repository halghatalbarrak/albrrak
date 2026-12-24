"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Card, Skeleton, ui, sp } from "@/components/ui";
import { arNum } from "@/lib/format";
import { tR } from "@/i18n/ar/report";
import { useLocale, useT } from "@/i18n/useT";
import { RecordTiles, useRecordMarks } from "@/components/RecordMarks";
import { StudentRecord } from "@/components/StudentRecord";
import rec from "@/components/student-record.module.css";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { makkahDayDate } from "@/lib/makkah-day";
import type {
  TeacherDailyReport,
  SupervisorDailyReport,
  AdminDailyReport,
  StudentDailyReport,
  MuddakirDailyReport,
} from "@/server/report-daily";
import { NoClassNotice } from "@/components/NoClassNotice";
import { isClassDay } from "@/lib/circle-days";
import type { NoClass } from "@/server/class-days";

type DailyReport =
  | TeacherDailyReport[]
  | SupervisorDailyReport
  | AdminDailyReport
  | StudentDailyReport
  | MuddakirDailyReport
  | { kind: "none"; date: string; noClass?: NoClass };

// ─── مكوّنات العرض ──────────────────────────────────────────────────────────

function AttRow({ label, value, dim }: { label: string; value: number; dim?: boolean }) {
  return (
    <>
      <span style={{ color: dim ? ui.color.muted : ui.color.text }}>{label}</span>
      <span style={{ textAlign: "start", color: dim ? ui.color.muted : ui.color.text }}>
        {arNum(value)}
      </span>
    </>
  );
}

function AttGrid({ att }: { att: { total: number; present: number; late: number; excused: number; absent: number; leftEarly: number; notRecorded: number } }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: `${sp(1)} ${sp(4)}`, fontSize: ui.text.xs, marginBottom: sp(3) }}>
      <AttRow label={tR("total")} value={att.total} />
      <AttRow label={tR("present")} value={att.present} />
      {att.late > 0 && <AttRow label={tR("late")} value={att.late} />}
      {att.excused > 0 && <AttRow label={tR("excused")} value={att.excused} />}
      {att.leftEarly > 0 && <AttRow label={tR("leftEarly")} value={att.leftEarly} />}
      <AttRow label={tR("absent")} value={att.absent} />
      {att.notRecorded > 0 && <AttRow label={tR("notRecorded")} value={att.notRecorded} dim />}
    </div>
  );
}

/** جدول يومٍ واحدٍ بهيئة السجلّ اليوميّ: سطرٌ لكلّ اسم، بلا تمريرٍ أفقيّ. */
function DayTable({ head, rows }: { head: string[]; rows: { key: string; name: string; cells: ReactNode[] }[] }) {
  return (
    <table className={rec.days} style={{ marginBottom: sp(3) }}>
      <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}><th scope="row" className={rec.wrapName}>{r.name}</th>{r.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

function TeacherReportView({ reports }: { reports: TeacherDailyReport[] }) {
  const t = useT("journey");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { markOrNone, attendance, murajaah } = useRecordMarks();
  if (reports.length === 0)
    return <Card><p style={{ color: ui.color.muted, margin: 0 }}>{tR("noCirclesAssigned")}</p></Card>;

  return (
    <>
      {reports.map((r) => (
        <Card key={r.circleId} style={{ marginBottom: sp(4) }}>
          <h3 style={{ margin: `0 0 ${sp(2)} 0`, fontSize: ui.text.base }}>{r.circleName}</h3>
          <RecordTiles items={[
            [t("sumAttendance"), fill(t("ofDays"), { n: n(r.attendance.present + r.attendance.late + r.attendance.leftEarly), total: n(r.attendance.total) })],
            [t("tarseekh"), n(r.students.filter((s) => s.tarseekhDone).length)],
            [t("murajaah"), n(r.students.filter((s) => s.murajaahDone).length)],
          ]} />

          <DayTable head={[tR("studentName"), t("colAttendance"), t("lesson"), t("colTarseekh"), t("colMurajaah")]}
            rows={r.students.map((s) => ({
              key: s.studentId, name: s.name,
              cells: [attendance(s.attendanceStatus), markOrNone(s.hifzMastered), markOrNone(s.tarseekhDone), murajaah(s.murajaahDone, s.murajaahCount)],
            }))} />

          {/* من لم يُسمَّع */}
          <div style={{ marginBottom: sp(3) }}>
            <div style={{ fontWeight: 600, fontSize: ui.text.xs, marginBottom: sp(1) }}>{tR("notRecitedTitle")}</div>
            {r.notRecited.length === 0
              ? <span style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{tR("noNotRecited")}</span>
              : <div style={{ fontSize: ui.text.xs }}>{r.notRecited.map((s) => s.name).join("، ")}</div>}
          </div>

          {/* مقاطع متكرّرة */}
          {r.repeated.length > 0 && (
            <div style={{ marginBottom: sp(3) }}>
              <div style={{ fontWeight: 600, fontSize: ui.text.xs, marginBottom: sp(1) }}>{tR("repeatedTitle")}</div>
              <div style={{ fontSize: ui.text.xs }}>
                {r.repeated.map((s) => `${s.name} (${arNum(s.hifzAttempts ?? 0)} محاولات)`).join("، ")}
              </div>
            </div>
          )}

          {/* ملاحظات المعلّمين */}
          <div style={{ marginTop: sp(3) }}>
            <div style={{ fontWeight: 600, fontSize: ui.text.xs, marginBottom: sp(1) }}>{tR("notesSectionTitle")}</div>
            {r.notes.length === 0 ? (
              <span style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{tR("notesEmpty")}</span>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
                {r.notes.map((n) => (
                  <div key={n.id} style={{ fontSize: ui.text.xs, padding: `${sp(1)} ${sp(2)}`, background: ui.color.surface, borderRadius: 6, border: `1px solid ${ui.color.border}` }}>
                    <span style={{ fontWeight: 600 }}>{n.studentName}</span>
                    {" · "}
                    <span style={{ color: ui.color.muted }}>{n.category}</span>
                    {" — "}
                    <span>{n.body}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      ))}
    </>
  );
}

function SupervisorReportView({ report }: { report: SupervisorDailyReport }) {
  return (
    <Card>
      <h3 style={{ margin: `0 0 ${sp(2)} 0`, fontSize: ui.text.base }}>{tR("attendanceSummary")}</h3>
      <AttGrid att={report.totals} />
      <DayTable head={[tR("circleName"), tR("present"), tR("absent"), tR("sessions")]}
        rows={report.circles.map((c) => ({ key: c.circleId, name: c.circleName, cells: [arNum(c.present), arNum(c.absent), arNum(c.sessions)] }))} />
    </Card>
  );
}

function AdminReportView({ report }: { report: AdminDailyReport }) {
  return (
    <Card>
      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: `${sp(2)} ${sp(6)}`, fontSize: ui.text.xs }}>
        <span style={{ color: ui.color.muted }}>{tR("totalStudents")}</span>
        <span style={{ fontWeight: 700 }}>{arNum(report.totalStudents)}</span>
        <span style={{ color: ui.color.muted }}>{tR("present")}</span>
        <span style={{ fontWeight: 700, color: ui.color.success }}>{arNum(report.present)}</span>
        <span style={{ color: ui.color.muted }}>{tR("absent")}</span>
        <span>{arNum(report.absent)}</span>
        <span style={{ color: ui.color.muted }}>{tR("totalSessions")}</span>
        <span>{arNum(report.sessions)}</span>
        <span style={{ color: ui.color.muted }}>{tR("attendanceRate")}</span>
        <span style={{ fontWeight: 700 }}>{arNum(report.attendanceRate)}%</span>
      </div>
    </Card>
  );
}

/** الطالب: نقاط يومه، ثم سجلّه اليوميّ نفسه الذي في صفحته. */
function StudentReportView({ report }: { report: StudentDailyReport }) {
  return (
    <Card>
      <p style={{ margin: `0 0 ${sp(3)}`, fontSize: ui.text.base }}>{tR("myPoints")}: <b>{arNum(report.pointsToday)}</b> {tR("pointsUnit")}</p>
      <StudentRecord src="/api/me/record" />
    </Card>
  );
}

function MuddakirReportView({ report }: { report: MuddakirDailyReport }) {
  const { none, markOrNone } = useRecordMarks();
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: sp(3) }}>
        <span style={{ fontWeight: 700 }}>{tR("muddakirTitle")}</span>
        <span style={{ color: ui.color.muted, fontSize: ui.text.xs }}>
          {tR("muddakirCompleted")}: {arNum(report.completed)}/{arNum(report.total)}
        </span>
      </div>
      <DayTable head={[tR("studentName"), tR("newPagesCol"), tR("ribatCol"), tR("reviewCol")]}
        rows={report.rows.map((r) => ({ key: r.studentId, name: r.name, cells: [r.newPages ? arNum(r.newPages) : none, markOrNone(r.ribatDone), markOrNone(r.reviewDone)] }))} />
    </Card>
  );
}

function ReportContent({ report }: { report: DailyReport }) {
  if (Array.isArray(report)) return <TeacherReportView reports={report} />;
  if (report.kind === "supervisor") return <SupervisorReportView report={report} />;
  if (report.kind === "admin") return <AdminReportView report={report} />;
  if (report.kind === "student") return <StudentReportView report={report} />;
  if (report.kind === "muddakir") return <MuddakirReportView report={report} />;
  if (report.noClass) return <NoClassNotice noClass={report.noClass} />;
  return <Card><p style={{ color: ui.color.muted, margin: 0 }}>{tR("noReport")}</p></Card>;
}

// ─── الصفحة الرئيسية ─────────────────────────────────────────────────────────

function prevDay(date: string): string {
  const d = new Date(`${date}T12:00:00+03:00`);
  d.setDate(d.getDate() - 1);
  return makkahDayDate(d);
}
function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00+03:00`);
  d.setDate(d.getDate() + 1);
  return makkahDayDate(d);
}

/** «حلقات اليوم»: ملخّص اليوم بحسب دور القارئ؛ الخادم يقرّر ما يراه. */
export default function TodayCirclesPage() {
  const { me } = useMe();
  const t = useT("nav");
  const todayStr = makkahDayDate(new Date());
  const [date, setDate] = useState(todayStr);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (d: string) => {
    setReport(null);
    setErr(null);
    try {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) { window.location.href = "/login"; return; }
      const qs = d !== todayStr ? `?date=${d}` : "";
      const res = await fetch(`/api/report/daily${qs}`, {
        headers: { authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) { setErr(tR("errLoad")); return; }
      setReport(await res.json() as DailyReport);
    } catch {
      setErr(tR("errLoad"));
    }
  }, [todayStr]);

  useEffect(() => { void load(date); }, [date, load]);

  const isToday = date === todayStr;
  // الجمعة والسبت ليسا من أيّام الحلقات فيُتخطّيان، إلا لمشرف مُدّكِر.
  const everyDay = !!report && !Array.isArray(report) && report.kind === "muddakir";
  const move = (step: (d: string) => string) => {
    let d = step(date);
    while (!everyDay && d !== todayStr && !isClassDay(d)) d = step(d);
    setDate(d);
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/report/today" title={t("tabTodayCircles")}
      crumbs={[{ label: t("home"), href: "/" }, { label: t("tabTodayCircles") }]}>
      {/* شريط التنقل */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: sp(3), marginBottom: sp(4) }}>
        <button onClick={() => move(prevDay)}
          style={{ background: "none", border: `1px solid ${ui.color.border}`, borderRadius: 6, padding: `${sp(1)} ${sp(3)}`, minHeight: 44, cursor: "pointer", color: ui.color.text }}>
          {tR("prevDay")}
        </button>
        <span style={{ fontWeight: 600, fontSize: ui.text.xs }}>
          {isToday ? tR("today") : bothCalendars(date, "ar")}
        </span>
        <button onClick={() => move(nextDay)} disabled={isToday}
          style={{ background: "none", border: `1px solid ${ui.color.border}`, borderRadius: 6, padding: `${sp(1)} ${sp(3)}`, minHeight: 44, cursor: isToday ? "default" : "pointer", color: isToday ? ui.color.muted : ui.color.text, opacity: isToday ? 0.5 : 1 }}>
          {tR("nextDay")}
        </button>
      </div>

      {err ? <p role="alert" style={{ color: ui.color.danger }}>{err}</p> : report === null ? <Skeleton height={240} /> : <ReportContent report={report} />}
    </AppShell>
  );
}
