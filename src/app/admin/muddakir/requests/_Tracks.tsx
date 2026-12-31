"use client";

import { useState } from "react";

import type { TrackRequestRow } from "@/server/muddakir-track";
import { Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { trackKey } from "@/lib/muddakir-track-key";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";

const API = "/api/muddakir/track";

/** طلبات الحفّاظ تغيير المسار: رأي المشرف، وقرار مدير مُدَّكِر. */
export function TrackRequests() {
  const t = useT("muddakirNotices"), tm = useT("muddakir"), td = useDataText();
  const locale = useLocale();
  const { data, state, retry } = useLoad<{ requests: TrackRequestRow[] }>(API);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const decide = async (r: TrackRequestRow, action: "approve" | "reject") => {
    setBusy(true); setMsg(null);
    const res = await apiFetch(API, { method: "POST", body: { action, studentId: r.studentId, track: r.requested, ...(action === "reject" ? { reason: reason[r.studentId] ?? "" } : {}) } }).catch(() => null);
    setBusy(false);
    setMsg(res?.ok ? { text: t(action === "approve" ? "accepted" : "rejected") } : { text: ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("failed"), bad: true });
    retry();
  };
  const rows = data?.requests ?? [];
  return (
    <section data-testid="track-requests" style={{ marginBottom: 24 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 8px" }}>{fill(t("requests"), { n: num(rows.length, locale) })}</h2>
      {msg && <p role={msg.bad ? "alert" : "status"} className={msg.bad ? c.error : c.note} style={{ marginBottom: 12 }}>{msg.text}</p>}
      {!data ? (state === "failed" ? <p role="alert" className={c.error}>{t("failed")} <button type="button" className={c.btn} onClick={retry}>{tm("retry")}</button></p> : <Skeleton height={90} />)
        : rows.length === 0 ? <p className={c.sub}>{t("none")}</p> : (
          <div className={c.form}>
            {rows.map((r) => (
              <article key={r.studentId} className={c.card} data-testid="track-request">
                <b>{td(r.name)}</b>
                <span>{fill(t("fromTo"), { a: tm(trackKey(r.track)), b: tm(trackKey(r.requested)) })}</span>
                <span className={c.sub}>{fill(t("askedOn"), { date: bothCalendars(r.day, locale) })}</span>
                <span className={c.sub} style={{ overflowWrap: "anywhere" }}>{r.opinion ? fill(t("opinion"), { name: td(r.opinionBy ?? ""), text: td(r.opinion) }) : t("noOpinion")}</span>
                <label className={c.field}>{t("reason")}<input type="text" maxLength={500} value={reason[r.studentId] ?? ""} onChange={(e) => setReason((p) => ({ ...p, [r.studentId]: e.target.value }))} /></label>
                <div className={c.acts}>
                  <button type="button" className={c.btnPrimary} disabled={busy} aria-label={`${t("accept")}: ${r.name}`} onClick={() => void decide(r, "approve")}>{t("accept")}</button>
                  <button type="button" className={c.btn} disabled={busy} aria-label={`${t("reject")}: ${r.name}`} onClick={() => void decide(r, "reject")}>{t("reject")}</button>
                </div>
              </article>
            ))}
          </div>
        )}
    </section>
  );
}
