"use client";

import { useEffect, useRef, useState } from "react";

import { AppShell, Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { addDays, hijriMonthDays } from "@/lib/hijri-month";
import { GOALS, type DayReport, type MonthGoals, type ProgramReport, type ReportsList, type ReportView } from "@/lib/program-reports";
import { drawReport, REPORT_H, REPORT_W, reportPages, reportPng } from "@/lib/report-draw";
import { drawHarvestPoster, posterDay } from "@/lib/poster-draw";
import { download, isApplePhone, shareImages } from "@/lib/share-images";
import { bothCalendars, fill, hijriMonthYear, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "./reports.module.css";

type Kind = ProgramReport["kind"];

export default function ReportsPage() {
  const { me } = useMe();
  const t = useT("nav");
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/reports" title={t("programReports")} noHero>
      {me ? <Reports /> : <Skeleton height={480} />}
    </AppShell>
  );
}

function Reports() {
  const t = useT("reports"), locale = useLocale();
  const { data, state, retry } = useLoad<ReportsList>("/api/reports");
  const [kind, setKind] = useState<Kind | null>(null);
  const [id, setId] = useState("");
  // ‎?day=‎ من صفحة اليوم القرآنيّ.
  useEffect(() => { const day = new URLSearchParams(window.location.search).get("day"); if (day) { setKind("day"); setId(day); } }, []);
  if (!data) return state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={480} />;
  const manages = data.manage.day || data.manage.month;
  if (!manages && !data.days.length && !data.months.length) return <p className={c.empty}>{t("emptyAll")}</p>;
  const shown: Kind = kind ?? (data.days.length ? "day" : "month");
  const rows = shown === "day"
    ? data.days.map((d) => ({ id: d.id, label: bothCalendars(d.date, locale), published: d.published }))
    : data.months.map((m) => ({ id: m.id, label: hijriMonthYear(m.date, locale), published: m.published }));
  // الشهريّ يبدأ بآخر شهرٍ اكتمل.
  const open = rows.find((r) => r.id === id) ?? rows.find((r) => shown === "day" || data.months.find((m) => m.id === r.id)!.complete) ?? rows[0];
  return (
    <div className={`${c.form} ${s.page}`}>
      <div className={s.kinds}>
        {(["day", "month"] as const).map((k) => <button key={k} type="button" aria-pressed={k === shown} onClick={() => { setKind(k); setId(""); }}>{t(k === "day" ? "tabDay" : "tabMonth")}</button>)}
      </div>
      {!open ? <p className={c.empty}>{t("empty")}</p> : (
        <>
          <div className={`${c.head} ${s.pick}`}>
            <select aria-label={t("pick")} value={open.id} onChange={(e) => { setKind(shown); setId(e.target.value); }}>
              {rows.map((r) => <option key={r.id} value={r.id}>{r.label}{data.manage[shown] ? ` · ${t(r.published ? "published" : "draft")}` : ""}</option>)}
            </select>
          </div>
          <Report key={`${shown}:${open.id}`} kind={shown} id={open.id} manage={data.manage[shown]} onChanged={retry} />
        </>
      )}
    </div>
  );
}

function Report({ kind, id, manage, onChanged }: { kind: Kind; id: string; manage: boolean; onChanged: () => void }) {
  const t = useT("reports"), locale = useLocale();
  const { data, state, retry } = useLoad<ReportView>(`/api/reports?kind=${kind}&id=${encodeURIComponent(id)}`);
  const sheets = useRef<(HTMLCanvasElement | null)[]>([]);
  const [drawn, setDrawn] = useState<string[]>([]);
  const [files, setFiles] = useState<File[] | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const report = data?.report, limits = data?.limits;

  useEffect(() => {
    if (!report || !limits) return;
    let live = true;
    setFiles(null);
    void Promise.all(Array.from({ length: reportPages(report) }, (_, i) => drawReport(sheets.current[i]!, report, limits, i, t, locale, () => live)))
      .then(async (said) => {
        if (!live) return;
        setDrawn(said.map((x) => x ?? ""));
        const blobs = await Promise.all(said.map((_, i) => reportPng(sheets.current[i]!)));
        const name = `albarrak-${report.kind}-${report.kind === "day" ? report.date : report.id}`;
        if (live) setFiles(blobs.map((b, i) => new File([b], `${name}${blobs.length > 1 ? `-${i + 1}` : ""}.png`, { type: "image/png" })));
      }).catch(() => { if (live) setNote({ ok: false, text: t("loadFailed") }); });
    return () => { live = false; };
  }, [report, limits, t, locale]);

  if (!report) return state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={480} />;
  const pages = reportPages(report), ready = drawn.length === pages, running = report.kind === "month" && !!report.until;

  const save = async () => {
    const pics = files!;
    // آيفون: لائحة المشاركة وحدها تحفظ في «الصور»، والتنزيل فيه يذهب إلى «الملفات».
    if (isApplePhone() && navigator.canShare?.({ files: pics })) { setNote({ ok: true, text: t("saveIos") }); return share(pics); }
    if (pics.length > 1) setNote({ ok: true, text: t("saveMany") });
    await download(pics);
  };
  const share = async (pics: File[]) => { if (!(await shareImages(pics))) setNote({ ok: true, text: t("shareOff") }); };
  const run = async (work: () => Promise<void>) => { setBusy(true); setNote(null); await work(); setBusy(false); };
  const post = async (body: object, done?: string) => {
    setBusy(true); setNote(null);
    const res = await apiFetch("/api/reports", { method: "POST", body: { id, ...body } }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setNote({ ok: false, text: t("failed") }); return false; }
    if (done) setNote({ ok: true, text: done });
    retry(); onChanged();
    return true;
  };
  const publish = (yes: boolean) => void post({ kind, publish: yes });

  return (
    <>
      {manage && (
        <section className={c.card} data-testid="publish">
          <div><span className={`${c.badge} ${data.published ? c.ok : c.warn}`}>{t(data.published ? "published" : "draft")}</span></div>
          {running && <p className={c.sub}>{t("monthOpen")}</p>}
          {data.changed && <p className={c.note}>{t("changed")}</p>}
          <div className={c.acts}>
            {!running && (!data.published || data.changed) && <button type="button" className={c.btnPrimary} disabled={busy || !ready} onClick={() => publish(true)}>{t(data.published ? "republish" : "publish")}</button>}
            {data.published && <button type="button" className={c.btn} disabled={busy} onClick={() => publish(false)}>{t("unpublish")}</button>}
            {data.goals && <button type="button" className={c.btn} onClick={() => setEditing(true)}>{fill(t("goalsTitle"), { month: hijriMonthYear(nextMonth(report.date), locale) })}</button>}
          </div>
        </section>
      )}
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? c.note : c.error}>{note.text}</p>}
      <div className={c.acts}>
        <button type="button" className={manage ? c.btn : c.btnPrimary} disabled={busy || !files} onClick={() => void run(save)}>{t("saveImage")}</button>
        <button type="button" className={c.btn} disabled={busy || !files} onClick={() => void run(() => share(files!))}>{t("share")}</button>
      </div>
      {Array.from({ length: pages }, (_, i) => (
        <canvas key={i} ref={(x) => { sheets.current[i] = x; }} width={REPORT_W} height={REPORT_H} className={s.sheet} role="img" data-testid="sheet" data-report-logos="" data-ready={ready}
          aria-label={`${fill(t("pageOf"), { n: num(i + 1, locale), of: num(pages, locale) })}: ${drawn[i] ?? ""}`} />
      ))}
      {report.kind === "day" && <Poster report={report} contact={data.contact ?? null} manage={manage} />}
      {editing && data.goals && <Goals goals={data.goals} month={nextMonth(report.date)} busy={busy} onClose={() => setEditing(false)} onSave={async (goals) => { if (await post({ goals }, t("saved"))) setEditing(false); }} />}
    </>
  );
}

/** صورة برنامج الحصاد للنشر: أرقامه مجموعةً ورقم التواصل. */
function Poster({ report, contact, manage }: { report: DayReport; contact: string | null; manage: boolean }) {
  const t = useT("reports"), locale = useLocale();
  const sheet = useRef<HTMLCanvasElement>(null);
  const [said, setSaid] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    setFile(null);
    void drawHarvestPoster(sheet.current!, posterDay(report), contact, t, locale, () => live).then(async (text) => {
      if (!live || text === null) return;
      setSaid(text);
      const blob = await reportPng(sheet.current!);
      if (live) setFile(new File([blob], `albarrak-harvest-${report.date}.png`, { type: "image/png" }));
    }).catch(() => { if (live) setNote({ ok: false, text: t("loadFailed") }); });
    return () => { live = false; };
  }, [report, contact, t, locale]);
  const share = async () => { if (!(await shareImages([file!]))) setNote({ ok: true, text: t("shareOff") }); };
  const save = async () => {
    if (isApplePhone() && navigator.canShare?.({ files: [file!] })) { setNote({ ok: true, text: t("saveIos") }); return share(); }
    await download([file!]);
  };
  return (
    <section className={c.form} data-testid="poster">
      <h2 className={s.posterTitle}>{t("posterTitle")}</h2>
      {manage && !contact && <p className={c.note}>{t("posterNoPhone")}</p>}
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? c.note : c.error}>{note.text}</p>}
      <div className={c.acts}>
        <button type="button" className={c.btnPrimary} style={{ minHeight: 44 }} disabled={!file} aria-label={`${t("share")} · ${t("posterTitle")}`} onClick={() => void share()}>{t("share")}</button>
        <button type="button" className={c.btn} style={{ minHeight: 44 }} disabled={!file} aria-label={`${t("saveImage")} · ${t("posterTitle")}`} onClick={() => void save()}>{t("saveImage")}</button>
      </div>
      <canvas ref={sheet} width={REPORT_W} height={REPORT_H} className={`${s.sheet} ${s.poster}`} role="img" data-testid="poster-sheet" data-report-logos="" data-ready={!!file} aria-label={said} />
    </section>
  );
}

const nextMonth = (iso: string) => addDays(hijriMonthDays(iso).at(-1)!, 1);

function Goals({ goals, month, busy, onClose, onSave }: { goals: MonthGoals; month: string; busy: boolean; onClose: () => void; onSave: (g: MonthGoals) => Promise<void> }) {
  const t = useT("reports"), locale = useLocale();
  const [values, setValues] = useState(() => Object.fromEntries(GOALS.map((k) => [k, goals[k] ? String(goals[k]) : ""])));
  const label = { faces: "goalFaces", exams: "goalExams", students: "goalStudents" } as const;
  return (
    <Modal open onClose={onClose} title={fill(t("goalsTitle"), { month: hijriMonthYear(month, locale) })}
      footer={<button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void onSave(Object.fromEntries(GOALS.map((k) => [k, Number(values[k])])))}>{t("save")}</button>}>
      <div className={c.form}>
        <p className={c.sub}>{t("goalsHint")}</p>
        <div className={s.goals}>
          {GOALS.map((k) => <label key={k} className={c.field}>{t(label[k])}<input inputMode="numeric" maxLength={7} value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value.replace(/\D/g, "") })} /></label>)}
        </div>
      </div>
    </Modal>
  );
}
