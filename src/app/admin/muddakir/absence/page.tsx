"use client";

import { useState } from "react";
import type { AbsenceView } from "@/server/quran-day-absence";
import type { RecordSummary } from "@/server/quran-day-record";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { QuranDayRecord } from "@/components/QuranDayRecord";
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

const TITLE = { restore: "restoreTitle", attended: "fixTitle", expel: "expelTitle" } as const;

/** المعتذرون عن اليوم القرآنيّ والموقوفون: إدارة المنصّة تقرأ وتبتّ، ومدير البرنامج يطّلع ويحدّد اليوم التعويضيّ. */
export default function QuranDayAbsencePage() {
  const { me } = useMe();
  const t = useT("listeners");
  const locale = useLocale();
  const { data, state, retry } = useLoad<AbsenceView>(API);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState<{ action: "restore" | "attended" | "expel" | "schedule" | "record"; id: string; studentId: string; name: string } | null>(null);
  const [value, setValue] = useState("");
  const [listener, setListener] = useState("");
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
  const ask = (action: "restore" | "attended" | "expel" | "schedule" | "record", x: { id: string; studentId: string; name: string }, day = "", by = "") => {
    setValue(day); setListener(by); setFailed(false); setAsked({ action, id: x.id, studentId: x.studentId, name: x.name });
  };
  const summary = (x: RecordSummary) => <p className={c.sub}>{fill(t("summary"), { attended: n(x.attended), apologised: n(x.apologised), absent: n(x.absent), suspended: n(x.suspended) })}</p>;
  const recordButton = (x: { id: string; studentId: string; name: string }) => <button type="button" className={c.btn} onClick={() => ask("record", x)}>{t("record")}</button>;
  const error = failed && <p role="alert" className={c.error}>{t("failed")}</p>;

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/absence" title={t("absTitle")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {!asked && error}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={`${c.form} ${s.page}`}>
          {!data.admin && <p className={c.note}>{t("absReadOnly")}</p>}

          {data.owed.length > 0 && <h2>{fill(t("owedTitle"), { n: n(data.owed.length) })}</h2>}
          {data.owed.map((x) => (
            <section key={x.id} className={c.card} data-testid="owed">
              <h3>{x.name}</h3>
              <div className={c.badges}>
                <span className={`${c.badge} ${x.makeupDate ? "" : c.warn} ${s.wrap}`}>{x.makeupDate ? date(x.makeupDate) : t("makeupNoDate")}</span>
                {x.makeupDate && x.makeupDate < today && <span className={`${c.badge} ${c.no}`}>{t("makeupPassed")}</span>}
              </div>
              {x.makeupDate && x.listener && <p className={c.sub}>{fill(t("withListener"), { name: x.listener })}</p>}
              <div className={c.acts}>
                <button type="button" className={x.makeupDate ? c.btn : c.btnPrimary} disabled={busy} onClick={() => ask("schedule", x, x.makeupDate ?? "", x.listenerId ?? "")}>{t(x.makeupDate ? "changeMakeup" : "setMakeup")}</button>
                {recordButton(x)}
              </div>
            </section>
          ))}

          <h2>{fill(t("suspendedTitle"), { n: n(data.suspended.length) })}</h2>
          {data.suspended.length === 0 && <p className={c.sub}>{t("suspendedNone")}</p>}
          {data.suspended.map((x) => (
            <section key={x.id} className={c.card} data-testid="suspended">
              <h3>{x.name}</h3>
              <p className={c.sub}>{fill(t("suspendedAt"), { date: date(x.at) })}</p>
              <div className={c.badges}>
                <span className={`${c.badge} ${x.hasExcuse ? c.ok : ""}`}>{t(x.hasExcuse ? "excuseWritten" : "excuseMissing")}</span>
              </div>
              {x.excuse && <p className={`${c.note} ${s.text}`}>{x.excuse}</p>}
              {x.apology && <p className={`${c.sub} ${s.text}`}>{fill(t("apologyBefore"), { text: x.apology })}</p>}
              {summary(x.summary)}
              <div className={c.acts}>
                {data.admin && <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => ask("restore", x)}>{t("restore")}</button>}
                {data.admin && <button type="button" className={c.btn} disabled={busy} onClick={() => ask("attended", x)}>{t("fixMark")}</button>}
                {data.admin && <button type="button" className={c.btn} disabled={busy} onClick={() => ask("expel", x)}>{t("expel")}</button>}
                {recordButton(x)}
              </div>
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
                </div>
                {a.reason && <p className={`${c.note} ${s.text}`}>{a.reason}</p>}
                {summary(a.summary)}
                <div className={c.acts}>
                  {data.admin && a.status === "PENDING" && <>
                    <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void send({ action: "accept", id: a.id })}>{t("accept")}</button>
                    <button type="button" className={c.btn} disabled={busy} onClick={() => void send({ action: "reject", id: a.id })}>{t("reject")}</button>
                  </>}
                  {recordButton(a)}
                </div>
              </section>
            );
          })}

          {data.decided.length > 0 && (
            <>
              <h2>{t("decidedTitle")}</h2>
              <ul className={`${c.card} ${s.list}`}>
                {data.decided.map((x) => {
                  const [label, tone] = DECISION[x.decision as keyof typeof DECISION];
                  return <li key={x.id}><b>{x.name}</b><span className={`${c.badge} ${tone} ${s.wrap}`}>{t(label)}</span><span className={c.sub}>{[date(x.at), x.by && fill(t("decidedBy"), { name: x.by }), x.reason].filter(Boolean).join(" · ")}</span><button type="button" className={c.link} onClick={() => ask("record", x)}>{t("record")}</button>{data.admin && x.decision === "RESTORED" && <button type="button" className={c.link} onClick={() => ask("attended", x)}>{t("fixMark")}</button>}</li>;
                })}
              </ul>
            </>
          )}
        </div>
      )}
      {asked?.action === "record" && <Modal open onClose={() => setAsked(null)} title={fill(t("recordTitle"), { name: asked.name })}><QuranDayRecord studentId={asked.studentId} /></Modal>}
      {asked && asked.action !== "record" && (
        <Modal open onClose={() => setAsked(null)} title={asked.action === "schedule" ? `${t("dayStateMakeup")}: ${asked.name}` : fill(t(TITLE[asked.action]), { name: asked.name })}>
          <form className={`${c.form} ${s.page}`} onSubmit={(e) => { e.preventDefault(); void send({ action: asked.action, id: asked.id, ...(asked.action === "schedule" ? { date: value, listenerId: listener } : { reason: value }) }); }}>
            {asked.action === "schedule" ? (
              <>
                <label className={c.field}>{t("makeupDate")}<input type="date" required min={today} value={value} onChange={(e) => setValue(e.target.value)} /></label>
                {value && <p className={c.sub}>{date(value)}</p>}
                <label className={c.field}>{t("makeupListener")}
                  <select required value={listener} onChange={(e) => setListener(e.target.value)}>
                    <option value="">{t("pickListener")}</option>
                    {data?.listeners.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </label>
              </>
            ) : asked.action === "attended" ? <p>{t("fixNote")}</p> : (
              <>
                <QuranDayRecord studentId={asked.studentId} />
                <p>{t(asked.action === "restore" ? "restoreNote" : "expelNote")}</p>
                <label className={c.field}>{t(asked.action === "restore" ? "reasonOptional" : "reason")}<textarea required={asked.action === "expel"} maxLength={500} rows={3} value={value} onChange={(e) => setValue(e.target.value)} /></label>
              </>
            )}
            {error}
            <div className={c.acts}>
              <button type="submit" className={asked.action === "expel" ? c.btnDanger : c.btnPrimary} disabled={busy || ((asked.action === "expel" || asked.action === "schedule") && !value.trim()) || (asked.action === "schedule" && !listener)}>{asked.action === "schedule" ? t("makeupSave") : t(asked.action === "attended" ? "fixYes" : asked.action)}</button>
              <button type="button" className={c.btn} disabled={busy} onClick={() => setAsked(null)}>{t("cancel")}</button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
  );
}
