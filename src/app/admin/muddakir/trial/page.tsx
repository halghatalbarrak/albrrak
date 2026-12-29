"use client";

import { useRef, useState } from "react";
import type { TrialPage, TrialRow } from "@/server/muddakir-trial";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { bothCalendars, fill } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

const API = "/api/muddakir/trial/manage";
const STATE = { live: c.ok, done: "", ended: c.no };
const TONE = { EASY: c.ok, MEDIUM: "", HEAVY: c.warn };

/** الفترة التجريبية: صوت الشيخ، والمدّة، والمستجدّون ورفقاؤهم وأجوبتهم. */
export default function TrialAdminPage() {
  const { me } = useMe();
  const t = useT("trial"), td = useDataText(), locale = useLocale();
  const { data, state, retry } = useLoad<TrialPage>(API);
  const [days, setDays] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const run = async (call: () => Promise<Response>) => {
    setBusy(true); setMsg(null);
    const res = await call().catch(() => null);
    setBusy(false); setConfirming(null);
    setMsg(res?.ok ? { bad: false, text: t("saved") } : { bad: true, text: ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("failed") });
    if (res?.ok) { setDays(null); setOther(""); retry(); }
  };
  const act = (body: object) => run(() => apiFetch(API, { method: "POST", body }));
  const upload = (audio: File) => run(async () => {
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    const form = new FormData();
    form.append("audio", audio);
    return fetch(API, { method: "PUT", headers: { authorization: `Bearer ${session?.access_token ?? ""}` }, body: form });
  });
  const sure = (key: string, label: string, ask: string, go: () => void) => (confirming === key
    ? <button type="button" className={c.btnDanger} disabled={busy} onClick={go}>{ask}</button>
    : <button type="button" className={c.btn} disabled={busy} onClick={() => setConfirming(key)}>{label}</button>);

  const card = (r: TrialRow) => (
    <section key={r.studentId} className={c.card} data-testid="trial-row">
      <div className={c.cardTop}><b>{td(r.name)}</b><span className={`${c.badge} ${STATE[r.state]}`}>{t(r.state)}</span></div>
      <div className={c.sub}>{fill(t("period"), { from: bothCalendars(r.startsOn, locale), to: bothCalendars(r.endsOn, locale) })}</div>
      <div className={c.sub}>{r.supervisor ? fill(t("supervisor"), { name: td(r.supervisor) }) : t("noSupervisor")}</div>
      {r.state === "live" ? (
        <label className={c.field}>{t("companion")}
          <select value={r.companion?.id ?? ""} disabled={busy} onChange={(e) => void act({ action: "companion", studentId: r.studentId, companionId: e.target.value })}>
            <option value="">{t(r.companion ? "noCompanion" : "pickCompanion")}</option>
            {r.companion && !r.options.includes(r.companion.id) && <option value={r.companion.id}>{td(r.companion.name)}</option>}
            {data!.companions.filter((x) => r.options.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{td(x.name)}</option>)}
          </select>
        </label>
      ) : r.companion && <div className={c.sub}>{t("companion")}: {td(r.companion.name)}</div>}
      {r.answers.length > 0 && <div><div className={c.sub}>{t("answers")}</div>
        {r.answers.map((a) => (
          <div key={a.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minHeight: 36 }}>
            <span className={`${c.badge} ${TONE[a.answer]}`}>{t(a.answer)}</span><span className={c.sub}>{bothCalendars(a.on, locale)}</span>
            {a.answer === "HEAVY" && !a.seen && !r.supervisor && <button type="button" className={c.btn} disabled={busy} onClick={() => void run(() => apiFetch("/api/muddakir/trial", { method: "POST", body: { action: "seen", id: a.id } }))}>{t("seen")}</button>}
          </div>
        ))}
      </div>}
      {r.state === "live" && <div className={c.acts}>{sure(r.studentId, t("end"), t("confirmEnd"), () => void act({ action: "end", studentId: r.studentId }))}</div>}
    </section>
  );

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/trial" title={t("title")} crumbs={[{ label: t("crumb") }, { label: t("title") }]}>
      {!data && (state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={300} />)}
      {data && (
        <div className={c.form}>
          <p className={c.note}>{t("adminIntro")}</p>
          {msg && <p role={msg.bad ? "alert" : "status"} className={msg.bad ? c.error : c.note} style={{ margin: 0 }}>{msg.text}</p>}
          <section className={c.card} data-testid="trial-audio">
            <h2>{t("adminWelcome")}</h2>
            <p className={c.sub} style={{ margin: 0 }}>{t("adminWelcomeNote")}</p>
            {data.welcome ? <audio controls preload="metadata" src={`/api/muddakir/trial/welcome/${data.welcome.id}`} style={{ width: "100%" }} /> : <p style={{ margin: 0 }}>{t("adminNoWelcome")}</p>}
            <input ref={file} type="file" hidden accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/x-m4a" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
            <div className={c.acts}>
              <button type="button" className={data.welcome ? c.btn : c.btnPrimary} disabled={busy} onClick={() => file.current?.click()}>{t(data.welcome ? "replace" : "upload")}</button>
              {data.welcome && sure("audio", t("remove"), t("confirmRemove"), () => void act({ action: "unwelcome" }))}
            </div>
          </section>
          <form className={c.card} onSubmit={(e) => { e.preventDefault(); void act({ action: "days", days: Number(days ?? data.days) }); }}>
            <label className={c.field}>{t("adminDays")}<input type="number" inputMode="numeric" required min={data.limits.min} max={data.limits.max} value={days ?? data.days} onChange={(e) => setDays(e.target.value)} /></label>
            <p className={c.sub} style={{ margin: 0 }}>{fill(t("adminDaysNote"), { min: String(data.limits.min), max: String(data.limits.max) })}</p>
            <div className={c.acts}><button type="submit" className={c.btn} disabled={busy || days === null}>{t("save")}</button></div>
          </form>
          <h2 style={{ margin: 0, fontSize: 16 }}>{t("adminList")}</h2>
          {data.rows.length === 0 ? <p className={c.empty}>{t("adminEmpty")}</p> : data.rows.map(card)}
          {data.others.length > 0 && (
            <form className={c.card} onSubmit={(e) => { e.preventDefault(); void act({ action: "start", studentId: other }); }}>
              <label className={c.field}>{t("adminStart")}
                <select required value={other} onChange={(e) => setOther(e.target.value)}><option value="">{t("pick")}</option>{data.others.map((x) => <option key={x.id} value={x.id}>{td(x.name)}</option>)}</select>
              </label>
              <div className={c.acts}><button type="submit" className={c.btn} disabled={busy || !other}>{t("begin")}</button></div>
            </form>
          )}
        </div>
      )}
    </AppShell>
  );
}
