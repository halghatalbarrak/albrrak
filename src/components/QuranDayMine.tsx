"use client";

import { useState } from "react";
import type { MyQuranDay } from "@/server/quran-day-absence";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { bothCalendars, fill } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import s from "./quran-day-mine.module.css";

const API = "/api/muddakir/quran-day/mine";
const STATE = { PENDING: "stPENDING", ACCEPTED: "stACCEPTED", REJECTED: "stREJECTED" } as const;

/**
 * الاعتذار عن اليوم القرآنيّ وعذر الموقوف: يكتبهما الحافظ نفسه.
 * `suspended`: شاشة الحافظ الموقوف، تظهر رسالتها وإن تعذّر التحميل.
 */
export function QuranDayMine({ suspended = false, onChange }: { suspended?: boolean; onChange?: () => void }) {
  const t = useT("listeners");
  const locale = useLocale();
  const { data: me, state, retry } = useLoad<MyQuranDay>(API);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const send = async (action: "apologise" | "excuse") => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(API, { method: "POST", body: { action, text } }).catch(() => null);
    setBusy(false);
    if (!res?.ok) setFailed(true); else { setText(""); setOpen(false); }
    retry();
  };
  const form = (label: string, action: "apologise" | "excuse", cancel?: () => void) => (
    <form className={c.form} onSubmit={(e) => { e.preventDefault(); void send(action); }}>
      <label className={c.field}>{label}<textarea required maxLength={500} rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {failed && <p role="alert" className={c.error}>{t("failed")}</p>}
      <div className={c.acts}>
        <button type="submit" className={c.btnPrimary} disabled={busy || !text.trim()}>{t("send")}</button>
        {cancel && <button type="button" className={c.btn} onClick={cancel}>{t("cancel")}</button>}
      </div>
    </form>
  );

  const stopped = me?.suspension;
  if (suspended || stopped)
    return (
      <section className={`${c.card} ${s.box}`} data-testid="quran-day-suspended">
        <h2>{t("meSuspended")}</h2>
        <p className={c.sub}>{t("suspendedInfo")}</p>
        {!me ? state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>
          : !stopped ? <button type="button" className={c.btn} onClick={onChange}>{t("refresh")}</button>
          : stopped.excuseSent ? <p role="status" className={c.note}>{t("excuseSent")}</p>
          : form(t("writeExcuse"), "excuse")}
      </section>
    );
  if (!me || !(me.makeup || me.apology || me.canApologise)) return null;
  return (
    <section className={`${c.card} ${s.box}`} data-testid="quran-day-mine">
      {me.makeup && <p className={c.note}>{me.makeup.date ? fill(t("makeupOn"), { date: bothCalendars(me.makeup.date, locale) }) : t("makeupWait")}</p>}
      {me.apology && <p role="status">{fill(t("apologyState"), { state: t(STATE[me.apology.status as keyof typeof STATE]) })}</p>}
      {me.canApologise && (open ? form(t("apologyReason"), "apologise", () => setOpen(false)) : <button type="button" className={c.btn} onClick={() => setOpen(true)}>{t("apologise")}</button>)}
    </section>
  );
}
