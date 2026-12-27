"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import type { QuranDayReport } from "@/server/quran-day";
import type { LiveView } from "@/server/quran-day-live";
import type { ClosingRow } from "@/server/quran-day-absence";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { QuranDayRecord } from "@/components/QuranDayRecord";
import { ReportLogos } from "@/components/ReportLogos";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import type { HizbStatus } from "@/lib/muddakir";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import { LiveDay } from "./_Live";
import s from "./quran-day.module.css";

const API = "/api/muddakir/quran-day";
const STATUS = { new: ["sNew", ""], active: ["sActive", c.warn], stopped: ["sStopped", c.no], done: ["sDone", c.ok] } as const;

/** المشرف: التحضير والإطلاق وحدهما. والمدير: معهما الفتح والإغلاق والتقرير. */
export default function QuranDayPage() {
  const { me } = useMe();
  const t = useT("listeners");
  const manages = !!me && (me.roles.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER") || !!me.muddakirStaff?.includes("MANAGER"));
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/quran-day" title={t("dayTitle")} crumbs={[{ label: t("crumb") }]}>
      {!me ? <Skeleton height={320} /> : manages ? <Director /> : <div className={`${c.form} ${s.page}`}><LiveDay /></div>}
    </AppShell>
  );
}

/** اليوم القرآنيّ عند المدير: فتحه وإغلاقه، وتقرير كلّ حافظٍ بأحزابه، وطباعته. */
function Director() {
  const t = useT("listeners"), td = useDataText();
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [day, setDay] = useState("");
  const { data, state, retry } = useLoad<QuranDayReport>(day ? `${API}?day=${encodeURIComponent(day)}` : API);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [closing, setClosing] = useState<ClosingRow[] | null>(null);
  const [unmarked, setUnmarked] = useState(0);
  const [changed, setChanged] = useState(false);
  const [record, setRecord] = useState<{ studentId: string; name: string } | null>(null);
  const current = data?.days.find((d) => !d.closedAt);
  const opened = !!current;
  const shown = data?.days.find((d) => d.id === data.dayId);
  const date = (iso: string) => bothCalendars(makkahDayDate(new Date(iso)), locale);

  const post = async (body: object) => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(API, { method: "POST", body }).catch(() => null);
    const key = res && !res.ok ? ((await res.json().catch(() => ({}))) as { key?: string }).key : null;
    setBusy(false);
    if (key === "quranDayListChanged") { await preview(); setChanged(true); return; }
    setClosing(null);
    if (!res?.ok) { setFailed(true); return; }
    setDay(""); retry();
  };
  /** من سيُوقَفون: يُعرضون للتأكيد قبل الإغلاق. */
  const preview = async () => {
    setBusy(true); setFailed(false); setChanged(false);
    const res = await apiFetch(`${API}?closing=1`).catch(() => null);
    const live = current?.live ? await apiFetch(`${API}/live`).then((r) => (r.ok ? (r.json() as Promise<LiveView>) : null)).catch(() => null) : null;
    setUnmarked(live?.hafiz.filter((h) => h.status === "NONE" && h.total > 0 && !h.apology).length ?? 0);
    const list = res?.ok ? ((await res.json().catch(() => null)) as ClosingRow[] | null) : null;
    setBusy(false); setClosing(list); setFailed(!list);
  };

  return (
    <>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {failed && <p role="alert" className={c.error}>{t("failed")}</p>}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={`${c.form} ${s.page}`}>
          <section className={`${c.card} no-print`} data-testid="day-state">
            <div><span className={`${c.badge} ${opened ? c.ok : ""}`}>{t(opened ? "dayStateOpen" : "dayStateClosed")}</span>{current?.makeup && <> <span className={`${c.badge} ${c.warn}`}>{t("dayStateMakeup")}</span></>}</div>
            {!opened && <p className={c.sub}>{t("dayNote")}</p>}
            {!opened && data.makeupDue > 0 && <p className={c.sub}>{t("makeupNote")}</p>}
            <div className={c.acts}>
              <button type="button" className={opened ? c.btn : c.btnPrimary} disabled={busy} onClick={() => void (opened ? preview() : post({ action: "open" }))}>{t(opened ? "closeDay" : "openDay")}</button>
              {!opened && data.makeupDue > 0 && <button type="button" className={c.btn} disabled={busy} onClick={() => void post({ action: "open", makeup: true })}>{fill(t("openMakeup"), { n: n(data.makeupDue) })}</button>}
              <Link className={c.btn} href="/admin/muddakir/listeners">{t("toListeners")}</Link>
              <Link className={c.btn} href="/admin/muddakir/absence">{t("toAbsence")}</Link>
            </div>
          </section>
          {current?.live && <LiveDay key={current.id} />}
          {!shown ? <p className={c.empty}>{t("noDays")}</p> : (
            <>
              <div className={`${c.head} no-print`} style={{ margin: 0 }}>
                {data.days.length > 1 && <select aria-label={t("pickDay")} value={shown.id} onChange={(e) => setDay(e.target.value)}>{data.days.map((d) => <option key={d.id} value={d.id}>{date(d.openedAt)}{d.makeup ? ` · ${t("dayStateMakeup")}` : ""}</option>)}</select>}
                <button type="button" className={c.btn} onClick={retry}>{t("refresh")}</button>
                <button type="button" className={c.btn} disabled={!data.hafiz.length} onClick={() => window.print()}>{t("print")}</button>
                {shown.closedAt && <Link className={c.btnPrimary} href={`/reports?day=${shown.id}`}>{t("shareReport")}</Link>}
              </div>
              <ReportLogos />
              <h2 className={s.title}>{fill(t("report"), { date: date(shown.openedAt) })}</h2>
              {data.hafiz.length === 0 && <p className={c.empty}>{t(shown.live ? "liveReportNone" : "reportNone")}</p>}
              {data.hafiz.map((h) => {
                const count = (x: HizbStatus) => n(h.hizbs.filter((z) => z.status === x).length);
                return (
                  <section key={h.studentId} className={`${c.card} ${s.hafiz}`} data-testid="report-hafiz">
                    <h3>{h.name}</h3>
                    <p className={c.sub}>{h.listener && <>{fill(t("withListener"), { name: td(h.listener) })}<br /></>}{h.hizbs.length ? fill(t("totals"), { done: count("done"), stopped: count("stopped"), active: count("active"), fresh: count("new") }) : t("noPages")}</p>
                    <div className="no-print"><button type="button" className={c.btn} onClick={() => setRecord(h)}>{t("record")}</button></div>
                    {h.hizbs.length > 0 && (
                      <table className={s.table}>
                        <thead><tr><th>{t("colHizb")}</th><th>{t("colErrors")}</th><th>{t("colDoubts")}</th><th>{t("colStatus")}</th><th>{t("colListener")}</th></tr></thead>
                        <tbody>
                          {h.hizbs.map((z) => (
                            <Fragment key={z.hizb}>
                              <tr>
                                <td><b>{n(z.hizb)}</b><br /><small>{fill(t("juz"), { n: n(z.juz) })}</small></td>
                                <td>{z.status === "new" ? "—" : n(z.errors)}</td>
                                <td>{z.status === "new" ? "—" : n(z.doubts)}</td>
                                <td><span className={`${c.badge} ${STATUS[z.status][1]}`}>{t(STATUS[z.status][0])}</span></td>
                                <td>{z.listeners.map(td).join(" · ") || "—"}</td>
                              </tr>
                              {(z.note || z.pending) && <tr className={s.note}><td colSpan={5}>{[z.pending && t("pendingDoubt"), z.note].filter(Boolean).join(" · ")}</td></tr>}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </div>
      )}
      {record && <Modal open onClose={() => setRecord(null)} title={fill(t("recordTitle"), { name: record.name })}><QuranDayRecord studentId={record.studentId} /></Modal>}
      {closing && (
        <Modal open onClose={() => setClosing(null)} title={t("closeDay")}>
          <div className={`${c.form} ${s.page}`} data-testid="closing">
            {changed && <p role="alert" className={c.error}>{t("listChanged")}</p>}
            <p>{closing.length ? fill(t("closeList"), { n: n(closing.length) }) : t("closeNone")}</p>
            {unmarked > 0 && <p className={c.note}>{fill(t("closeUnmarked"), { n: n(unmarked) })}</p>}
            {closing.length > 0 && (
              <>
                <ul className={s.absent}>{closing.map((r) => <li key={r.studentId}><b>{r.name}</b>{r.listener && <span className={c.sub}>{fill(t("withListener"), { name: r.listener })}</span>}{r.apologyPending && <span className={`${c.badge} ${c.warn}`}>{t("apologyPending")}</span>}</li>)}</ul>
                <p className={c.sub}>{t("closeOffline")}</p>
              </>
            )}
            <div className={c.acts}>
              <button type="button" className={closing.length ? c.btnDanger : c.btnPrimary} disabled={busy} onClick={() => void post({ action: "close", confirmed: closing.map((r) => r.studentId) })}>{closing.length ? fill(t("closeConfirm"), { n: n(closing.length) }) : t("closeDay")}</button>
              <button type="button" className={c.btn} disabled={busy} onClick={() => setClosing(null)}>{t("cancel")}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
