"use client";

import { useState, type FormEvent } from "react";
import type { DeputyPage, DeputyRow } from "@/server/muddakir-deputy";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

const API = "/api/muddakir/deputies";
const TONE = { active: c.ok, upcoming: c.warn, ended: "", cancelled: c.no };

/** الإنابة المؤقّتة: المدير يوزّع حفّاظ المشرف الغائب على نائبٍ أو أكثر، من يومٍ إلى يوم. */
export default function DeputiesPage() {
  const { me } = useMe();
  const t = useT("deputies"), td = useDataText();
  const locale = useLocale();
  const { comma } = useFormat();
  const { data, state, retry } = useLoad<DeputyPage>(API);
  const [absentId, setAbsentId] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const today = makkahDayDate(new Date());

  const absent = data?.supervisors.find((x) => x.id === absentId);
  const deputies = data?.supervisors.filter((x) => x.id !== absentId) ?? [];
  const options = deputies.map((x) => <option key={x.id} value={x.id}>{td(x.name)}</option>);
  const all = absent?.hafiz.map((h) => chosen[h.studentId] ?? "") ?? [];
  const same = all.length && all.every((x) => x === all[0]) ? all[0] : "";

  const send = async (method: "POST" | "DELETE", body: object) => {
    setBusy(true); setError(null); setSaved(false);
    const res = await apiFetch(API, { method, body }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      if (method === "POST") { setAbsentId(""); setStartsOn(""); setEndsOn(""); setChosen({}); setSaved(true); }
      setConfirming(null); retry();
      return;
    }
    setError(((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("failed"));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send("POST", { absentId, startsOn, endsOn, items: Object.entries(chosen).filter(([, d]) => d).map(([studentId, deputyId]) => ({ studentId, deputyId })) });
  };

  const row = (r: DeputyRow) => (
    <section key={r.id} className={c.card} data-testid="deputy-row">
      <div className={c.cardTop}><b>{fill(t("forWhom"), { name: td(r.absentName) })}</b></div>
      <div className={c.sub}>{fill(t("period"), { from: bothCalendars(r.from, locale), to: bothCalendars(r.to, locale) })} · {fill(t("by"), { name: td(r.createdByName) })}</div>
      {r.deputies.map((d) => {
        const key = `${r.id}:${d.id}`;
        return (
          <div key={d.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 10 }}>
            <span style={{ flex: "1 1 200px" }}><b>{td(d.name)}</b> <span className={`${c.badge} ${TONE[d.state]}`}>{t(d.state)}</span><br /><span className={c.sub}>{d.hafiz.map(td).join(comma)}</span></span>
            {(d.state === "active" || d.state === "upcoming") && (
              confirming === key
                ? <button type="button" className={c.btnDanger} disabled={busy} onClick={() => void send("DELETE", { id: r.id, deputyId: d.id })}>{t("confirmEnd")}</button>
                : <button type="button" className={c.btn} disabled={busy} onClick={() => setConfirming(key)}>{t("end")}</button>
            )}
          </div>
        );
      })}
    </section>
  );

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/deputies" title={t("title")} crumbs={[{ label: t("crumb") }, { label: t("title") }]}>
      {!data && (state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={300} />)}
      {data && (
        <div className={c.form}>
          <p className={c.note}>{t("intro")}</p>
          {!data.supervisors.some((x) => x.hafiz.length) ? <p className={c.empty}>{t("noAbsent")}</p> : (
            <form className={`${c.card} ${c.form}`} onSubmit={submit} data-testid="deputy-form">
              <label className={c.field}>{t("absent")}
                <select required value={absentId} onChange={(e) => { setAbsentId(e.target.value); setChosen({}); setSaved(false); }}>
                  <option value="">{t("pick")}</option>
                  {data.supervisors.filter((x) => x.hafiz.length).map((x) => <option key={x.id} value={x.id}>{td(x.name)}</option>)}
                </select>
              </label>
              <div className={c.two}>
                <label className={c.field}>{t("from")}<input type="date" required min={today} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} /></label>
                <label className={c.field}>{t("to")}<input type="date" required min={startsOn || today} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></label>
              </div>
              {absent && <>
                <label className={c.field}>{t("forAll")}
                  <select value={same} onChange={(e) => setChosen(Object.fromEntries(absent.hafiz.map((h) => [h.studentId, e.target.value])))}><option value="">{t("pick")}</option>{options}</select>
                </label>
                <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
                  <legend style={{ fontWeight: 700, marginBottom: 8 }}>{t("perHafiz")}</legend>
                  {absent.hafiz.map((h) => (
                    <label key={h.studentId} className={c.field}>{td(h.name)}
                      <select value={chosen[h.studentId] ?? ""} onChange={(e) => setChosen({ ...chosen, [h.studentId]: e.target.value })}><option value="">{t("nobody")}</option>{options}</select>
                    </label>
                  ))}
                </fieldset>
              </>}
              <div className={c.acts}><button type="submit" className={c.btnPrimary} disabled={busy || !Object.values(chosen).some(Boolean)}>{t("submit")}</button></div>
            </form>
          )}
          {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
          {saved && <p className={c.note} role="status">{t("saved")}</p>}
          <h2 style={{ margin: 0, fontSize: 16 }}>{t("list")}</h2>
          {data.rows.length === 0 ? <p className={c.empty}>{t("empty")}</p> : data.rows.map(row)}
        </div>
      )}
    </AppShell>
  );
}
