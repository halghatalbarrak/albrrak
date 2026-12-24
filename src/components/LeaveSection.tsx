"use client";

import { useState, type FormEvent } from "react";
import type { LeaveRow } from "@/server/leave";
import { LeaveText, weekdayIso } from "@/components/LeaveText";
import { Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { addMonths, LEAVE_MAX_MONTHS } from "@/lib/leave";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, fullDate, num, weekday } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import s from "./leave.module.css";

const KINDS = ["Day", "Range", "Weekly"] as const;
type Kind = (typeof KINDS)[number];
const TONE: Record<LeaveRow["state"], string> = { APPROVED: c.ok, PENDING: c.warn, REJECTED: c.no, CANCELLED: "" };

/** استئذان الابن: طلبٌ ليومٍ أو لمدّةٍ أو متكرّرٌ أسبوعيّاً، وقائمة ما طُلب مع إلغاء ما بقي. */
export function LeaveSection({ studentId }: { studentId: string }) {
  const t = useT("leave");
  const locale = useLocale();
  const today = makkahDayDate(new Date());
  const { data, state, retry } = useLoad<{ leaves: LeaveRow[] }>(`/api/guardian/children/${studentId}/leaves`);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("Day");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const post = async (url: string, body: object) => {
    setBusy(true); setError(null); setSent(false);
    const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
    setBusy(false);
    if (res?.ok) { retry(); return true; }
    setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("failed"));
    return false;
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await post("/api/attendance/excuse", { kind: "LEAVE", studentId, from, to: kind === "Day" ? from : to, weekdays: kind === "Weekly" ? days : null, reason });
    if (ok) { setOpen(false); setSent(true); setFrom(""); setTo(""); setDays([]); setReason(""); }
  };
  const cancel = async (id: string) => { if (await post(`/api/attendance/excuse/${id}/cancel`, {})) setConfirming(null); };

  return (
    <section className={`${c.card} ${c.form} ${s.box}`} data-testid="leave">
      <div className={s.head}>
        <h2>{t("title")}</h2>
        {!open && <button type="button" className={c.btnPrimary} onClick={() => { setOpen(true); setSent(false); setError(null); }}>{t("add")}</button>}
      </div>
      {sent && <p className={c.note} role="status">{t("sent")}</p>}
      {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}

      {open && (
        <form className={c.form} onSubmit={(e) => void submit(e)} data-testid="leave-form">
          <p className={c.note}>{t("intro")}</p>
          <div className={s.kinds} role="group" aria-label={t("kind")}>
            {KINDS.map((k) => <button key={k} type="button" className={c.chip} aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`kind${k}`)}</button>)}
          </div>
          {kind === "Weekly" && (
            <div className={s.kinds} role="group" aria-label={t("weekdays")}>
              {[0, 1, 2, 3, 4].map((i) => (
                <button key={i} type="button" className={c.chip} aria-pressed={days.includes(i)} onClick={() => setDays((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))}>{weekday(weekdayIso(i), locale)}</button>
              ))}
            </div>
          )}
          <div className={kind === "Day" ? undefined : c.two}>
            <label className={c.field}>{t(kind === "Day" ? "date" : "from")}
              <input type="date" required min={today} value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            {kind !== "Day" && (
              <label className={c.field}>{t("to")}
                <input type="date" required min={from || today} max={from ? addMonths(from, LEAVE_MAX_MONTHS) : undefined} value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            )}
          </div>
          {kind !== "Day" && <span className={c.sub}>{t("max")}</span>}
          <label className={c.field}>{t("reason")}
            <textarea required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className={c.acts}>
            <button type="submit" className={c.btnPrimary} disabled={busy || (kind === "Weekly" && !days.length)}>{t(busy ? "sending" : "send")}</button>
            <button type="button" className={c.btn} disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("close")}</button>
          </div>
        </form>
      )}

      {state === "failed" && <p className={c.error} style={{ margin: 0 }}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {!data && state === "loading" && <Skeleton height={60} />}
      {data?.leaves.length === 0 && !open && <span className={c.sub}>{t("empty")}</span>}
      {data?.leaves.map((l) => (
        <div key={l.id} className={s.row} data-testid="leave-row">
          <span className={`${c.badge} ${TONE[l.state]}`}>{t(`st${l.state}`)}</span>
          <b><LeaveText leave={l} /></b>
          <span>{l.reason}</span>
          {l.note && <span className={c.sub}>{l.note}</span>}
          {l.cancelledFrom
            ? <span className={c.sub}>{fill(t("cancelledFrom"), { d: fullDate(l.cancelledFrom, locale).hijri })}</span>
            : l.days > 1 && <span className={c.sub}>{fill(t("days"), { n: num(l.days, locale) })}{l.state === "APPROVED" && <> · {fill(t("left"), { n: num(l.left, locale) })}</>}</span>}
          {l.left > 0 && (confirming === l.id ? (
            <div className={c.acts}>
              <button type="button" className={c.btnDanger} disabled={busy} onClick={() => void cancel(l.id)}>{t("confirmCancel")}</button>
              <button type="button" className={c.btn} disabled={busy} onClick={() => setConfirming(null)}>{t("keep")}</button>
            </div>
          ) : <div className={c.acts}><button type="button" className={c.btn} disabled={busy} onClick={() => setConfirming(l.id)}>{t("cancel")}</button></div>)}
        </div>
      ))}
    </section>
  );
}
