"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import type { QuranDayReport } from "@/server/quran-day";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import type { HizbStatus } from "@/lib/muddakir";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "./quran-day.module.css";

const API = "/api/muddakir/quran-day";
const STATUS = { new: ["sNew", ""], active: ["sActive", c.warn], stopped: ["sStopped", c.no], done: ["sDone", c.ok] } as const;

/** اليوم القرآنيّ عند المدير: فتحه وإغلاقه، وتقرير كلّ حافظٍ بأحزابه، وطباعته. */
export default function QuranDayPage() {
  const { me } = useMe();
  const t = useT("listeners");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [day, setDay] = useState("");
  const { data, state, retry } = useLoad<QuranDayReport>(day ? `${API}?day=${encodeURIComponent(day)}` : API);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const opened = data?.days.some((d) => !d.closedAt) ?? false;
  const shown = data?.days.find((d) => d.id === data.dayId);
  const date = (iso: string) => bothCalendars(makkahDayDate(new Date(iso)), locale);

  const toggle = async () => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(API, { method: "POST", body: { action: opened ? "close" : "open" } }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setFailed(true); return; }
    setDay(""); retry();
  };

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/quran-day" title={t("dayTitle")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {failed && <p role="alert" className={c.error}>{t("failed")}</p>}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={`${c.form} ${s.page}`}>
          <section className={`${c.card} no-print`} data-testid="day-state">
            <div><span className={`${c.badge} ${opened ? c.ok : ""}`}>{t(opened ? "dayStateOpen" : "dayStateClosed")}</span></div>
            <p className={c.sub}>{t("dayNote")}</p>
            <div className={c.acts}>
              <button type="button" className={opened ? c.btn : c.btnPrimary} disabled={busy} onClick={() => void toggle()}>{t(opened ? "closeDay" : "openDay")}</button>
              <Link className={c.btn} href="/admin/muddakir/listeners">{t("toListeners")}</Link>
            </div>
          </section>
          {!shown ? <p className={c.empty}>{t("noDays")}</p> : (
            <>
              <div className={`${c.head} no-print`} style={{ margin: 0 }}>
                {data.days.length > 1 && <select aria-label={t("pickDay")} value={shown.id} onChange={(e) => setDay(e.target.value)}>{data.days.map((d) => <option key={d.id} value={d.id}>{date(d.openedAt)}</option>)}</select>}
                <button type="button" className={c.btn} onClick={retry}>{t("refresh")}</button>
                <button type="button" className={c.btn} disabled={!data.hafiz.length} onClick={() => window.print()}>{t("print")}</button>
              </div>
              <h2 className={s.title}>{fill(t("report"), { date: date(shown.openedAt) })}</h2>
              {data.hafiz.length === 0 && <p className={c.empty}>{t("reportNone")}</p>}
              {data.hafiz.map((h) => {
                const count = (x: HizbStatus) => n(h.hizbs.filter((z) => z.status === x).length);
                return (
                  <section key={h.studentId} className={`${c.card} ${s.hafiz}`} data-testid="report-hafiz">
                    <h3>{h.name}</h3>
                    <p className={c.sub}>{h.listener && <>{fill(t("withListener"), { name: h.listener })}<br /></>}{h.hizbs.length ? fill(t("totals"), { done: count("done"), stopped: count("stopped"), active: count("active"), fresh: count("new") }) : t("noPages")}</p>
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
                                <td>{z.listeners.join(" · ") || "—"}</td>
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
    </AppShell>
  );
}
