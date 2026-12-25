"use client";

import { useState } from "react";
import type { AbsenceView } from "@/server/quran-day-absence";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "./absence.module.css";

const API = "/api/muddakir/quran-day/absence";
const APOLOGY = { PENDING: ["stPENDING", c.warn], ACCEPTED: ["stACCEPTED", c.ok], REJECTED: ["stREJECTED", c.no] } as const;
const DECISION = { RESTORED: ["dRESTORED", c.ok], EXPELLED: ["dEXPELLED", c.no], ATTENDED: ["dATTENDED", ""] } as const;

/** المعتذرون عن اليوم القرآنيّ والموقوفون: إدارة المنصّة تقرأ وتبتّ، ومدير البرنامج يطّلع. */
export default function QuranDayAbsencePage() {
  const { me } = useMe();
  const t = useT("listeners");
  const locale = useLocale();
  const { data, state, retry } = useLoad<AbsenceView>(API);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState<{ action: "restore" | "expel"; id: string; name: string } | null>(null);
  const [value, setValue] = useState("");
  const n = (x: number) => num(x, locale);
  const today = makkahDayDate(new Date());
  const date = (iso: string) => bothCalendars(iso.length > 10 ? makkahDayDate(new Date(iso)) : iso, locale);

  const send = async (body: object) => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(API, { method: "POST", body }).catch(() => null);
    setBusy(false);
    setFailed(!res?.ok);
    if (res?.ok) setAsked(null);
    retry();
  };
  const ask = (action: "restore" | "expel", x: { id: string; name: string }) => { setValue(""); setFailed(false); setAsked({ action, id: x.id, name: x.name }); };
  const error = failed && <p role="alert" className={c.error}>{t("failed")}</p>;

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/absence" title={t("absTitle")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {!asked && error}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={`${c.form} ${s.page}`}>
          {!data.admin && <p className={c.note}>{t("absReadOnly")}</p>}

          <h2>{fill(t("suspendedTitle"), { n: n(data.suspended.length) })}</h2>
          {data.suspended.length === 0 && <p className={c.sub}>{t("suspendedNone")}</p>}
          {data.suspended.map((x) => (
            <section key={x.id} className={c.card} data-testid="suspended">
              <h3>{x.name}</h3>
              <p className={c.sub}>{fill(t("suspendedAt"), { date: date(x.at) })}</p>
              <div className={c.badges}>
                <span className={`${c.badge} ${x.hasExcuse ? c.ok : ""}`}>{t(x.hasExcuse ? "excuseWritten" : "excuseMissing")}</span>
                {x.byGuardian && <span className={c.badge}>{t("byGuardian")}</span>}
              </div>
              {x.excuse && <p className={`${c.note} ${s.text}`}>{x.excuse}</p>}
              {x.apology && <p className={`${c.sub} ${s.text}`}>{fill(t("apologyBefore"), { text: x.apology })}</p>}
              {data.admin && (
                <div className={c.acts}>
                  <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => ask("restore", x)}>{t("restore")}</button>
                  <button type="button" className={c.btn} disabled={busy} onClick={() => ask("expel", x)}>{t("expel")}</button>
                </div>
              )}
            </section>
          ))}

          <h2>{fill(t("apologiesTitle"), { n: n(data.apologies.length) })}</h2>
          {data.apologies.length === 0 && <p className={c.sub}>{t("apologiesNone")}</p>}
          {data.apologies.map((a) => {
            const [label, tone] = APOLOGY[a.status as keyof typeof APOLOGY];
            return (
              <section key={a.id} className={c.card} data-testid="apology">
                <h3>{a.name}</h3>
                <p className={c.sub}>{date(a.at)}</p>
                <div className={c.badges}>
                  <span className={`${c.badge} ${tone}`}>{t(label)}</span>
                  {a.byGuardian && <span className={c.badge}>{t("byGuardian")}</span>}
                </div>
                {a.reason && <p className={`${c.note} ${s.text}`}>{a.reason}</p>}
                {data.admin && a.status === "PENDING" && (
                  <div className={c.acts}>
                    <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void send({ action: "accept", id: a.id })}>{t("accept")}</button>
                    <button type="button" className={c.btn} disabled={busy} onClick={() => void send({ action: "reject", id: a.id })}>{t("reject")}</button>
                  </div>
                )}
              </section>
            );
          })}

          {data.owed.length > 0 && (
            <>
              <h2>{fill(t("owedTitle"), { n: n(data.owed.length) })}</h2>
              <ul className={`${c.card} ${s.list}`}>{data.owed.map((x) => <li key={x.id}><b>{x.name}</b><span className={c.sub}>{date(x.makeupDate)}</span></li>)}</ul>
            </>
          )}
          {data.decided.length > 0 && (
            <>
              <h2>{t("decidedTitle")}</h2>
              <ul className={`${c.card} ${s.list}`}>
                {data.decided.map((x) => {
                  const [label, tone] = DECISION[x.decision as keyof typeof DECISION];
                  return <li key={x.id}><b>{x.name}</b><span className={`${c.badge} ${tone} ${s.wrap}`}>{t(label)}</span><span className={c.sub}>{date(x.at)}{x.reason ? ` · ${x.reason}` : ""}</span></li>;
                })}
              </ul>
            </>
          )}
        </div>
      )}
      {asked && (
        <Modal open onClose={() => setAsked(null)} title={fill(t(asked.action === "restore" ? "restoreTitle" : "expelTitle"), { name: asked.name })}>
          <form className={`${c.form} ${s.page}`} onSubmit={(e) => { e.preventDefault(); void send({ action: asked.action, id: asked.id, ...(asked.action === "restore" ? { date: value } : { reason: value }) }); }}>
            <p>{t(asked.action === "restore" ? "restoreNote" : "expelNote")}</p>
            {asked.action === "restore"
              ? <label className={c.field}>{t("makeupDate")}<input type="date" required min={today} value={value} onChange={(e) => setValue(e.target.value)} /></label>
              : <label className={c.field}>{t("reason")}<textarea required maxLength={500} rows={3} value={value} onChange={(e) => setValue(e.target.value)} /></label>}
            {asked.action === "restore" && value && <p className={c.sub}>{date(value)}</p>}
            {error}
            <div className={c.acts}>
              <button type="submit" className={asked.action === "restore" ? c.btnPrimary : c.btnDanger} disabled={busy || !value.trim()}>{t(asked.action)}</button>
              <button type="button" className={c.btn} disabled={busy} onClick={() => setAsked(null)}>{t("cancel")}</button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
  );
}
