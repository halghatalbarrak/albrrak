"use client";

import { useCallback, useEffect, useState } from "react";
import type { BacklogRow, MaraqiStudent, SeasonStudent, SeasonView } from "@/server/hasad-open";
import { Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, hijriDayMonth, num } from "@/lib/ui-format";
import s from "./hasad.module.css";

/** يُرسل، ويعيد الجواب أو سبب الرفض. */
export async function send<T>(url: string, method: string, body: object | undefined, failed: string): Promise<{ data: T } | { error: string }> {
  const res = await apiFetch(url, { method, body }).catch(() => null);
  const j = (await res?.json().catch(() => null)) as (T & { error?: string }) | null | undefined;
  return res?.ok ? { data: j as T } : { error: j?.error ?? failed };
}

function useList<T>(url: string): { rows: T[] | null; failed: boolean; reload: () => void } {
  const [rows, setRows] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    setFailed(false);
    void apiFetch(url).then(async (r) => { if (!r.ok) throw new Error(); setRows(((await r.json()) as { students: T[] }).students); }).catch(() => setFailed(true));
  }, [url]);
  useEffect(() => { reload(); }, [reload]);
  return { rows, failed, reload };
}

const matches = (x: { name: string; circle: string }, q: string) => !q.trim() || `${x.name} ${x.circle}`.includes(q.trim());

// ─────────── الفصليّ ───────────

export function Seasons({ seasons, circles, onChanged }: { seasons: SeasonView[]; circles: { id: string; name: string }[]; onChanged: (message: string) => void }) {
  const t = useT("hasad");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [opening, setOpening] = useState(false);
  const [dropping, setDropping] = useState<SeasonView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drop = async () => {
    setBusy(true); setError(null);
    const r = await send(`/api/hasad/seasons/${dropping!.id}`, "DELETE", undefined, t("failed"));
    setBusy(false); setDropping(null);
    if ("error" in r) setError(r.error); else onChanged(t("done"));
  };
  return (
    <>
      <button type="button" className={`${c.btnPrimary} ${s.wide}`} onClick={() => setOpening(true)}>+ {t("openSeason")}</button>
      {error && <p className={c.error} role="alert">{error}</p>}
      {seasons.length === 0 && <p className={c.empty}>{t("seasonEmpty")}</p>}
      {seasons.map((x) => (
        <section key={x.id} className={s.card} data-testid="season">
          <div className={s.top}>
            <div className={s.grow}><h2>{x.name}</h2><p className={s.note}>{hijriDayMonth(x.startsOn, locale)} – {hijriDayMonth(x.endsOn, locale)}</p></div>
            {x.cancelled ? <span className={s.pill}>{t("seasonCancelled")}</span> : <button type="button" className={c.btn} disabled={busy} onClick={() => setDropping(x)}>{t("seasonCancel")}</button>}
          </div>
          <div className={s.bar}><i style={{ width: `${x.students.length ? (x.done / x.students.length) * 100 : 0}%` }} /></div>
          <p className={s.note}>{fill(t("seasonDone"), { a: n(x.done), b: n(x.students.length) })}</p>
          <Follow label={t("seasonLeft")} rows={x.students.filter((r) => r.state === "LEFT")} />
          <Follow label={t("seasonFinished")} rows={x.students.filter((r) => r.state === "DONE")} />
          <Follow label={t("seasonRestarted")} rows={x.students.filter((r) => r.state === "RESTARTED")} />
        </section>
      ))}
      <SeasonDialog open={opening} circles={circles} onClose={() => setOpening(false)} onOpened={(count) => { setOpening(false); onChanged(fill(t("seasonOpened"), { n: n(count) })); }} />
      <Modal open={dropping !== null} onClose={() => setDropping(null)} title={t("seasonCancel")} footer={<>
        <button type="button" className={c.btnDanger} disabled={busy} onClick={() => void drop()}>{t("seasonCancel")}</button>
        <button type="button" className={c.btn} onClick={() => setDropping(null)}>{t("back")}</button>
      </>}>{fill(t("seasonCancelAsk"), { name: dropping?.name ?? "" })}</Modal>
    </>
  );
}

function Follow({ label, rows }: { label: string; rows: SeasonStudent[] }) {
  const locale = useLocale();
  if (rows.length === 0) return null;
  return (
    <details className={s.follow}>
      <summary>{label} <b>{num(rows.length, locale)}</b></summary>
      <ul>{rows.map((r) => <li key={r.studentId}>{r.name} <small>{r.circle}</small></li>)}</ul>
    </details>
  );
}

function SeasonDialog({ open, circles, onClose, onOpened }: { open: boolean; circles: { id: string; name: string }[]; onClose: () => void; onOpened: (students: number) => void }) {
  const t = useT("hasad");
  const today = makkahDayDate(new Date());
  const [name, setName] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [some, setSome] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    const r = await send<{ students: number }>("/api/hasad/seasons", "POST", { name, startsOn: from, endsOn: to, circleIds: some ? ids : [] }, t("failed"));
    setBusy(false);
    if ("error" in r) { setError(r.error); return; }
    setName(""); setTo(""); setIds([]); setSome(false);
    onOpened(r.data.students);
  };
  return (
    <Modal open={open} onClose={onClose} title={t("openSeason")} footer={<>
      <button type="button" className={c.btnPrimary} disabled={busy || !name.trim() || !from || !to || (some && ids.length === 0)} onClick={() => void save()}>{t("openSeason")}</button>
      <button type="button" className={c.btn} onClick={onClose}>{t("cancel")}</button>
    </>}>
      <div className={c.form}>
        {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
        <label className={c.field}>{t("seasonName")}<input value={name} maxLength={80} placeholder={t("seasonNamePh")} onChange={(e) => setName(e.target.value)} /></label>
        <div className={c.two}>
          <label className={c.field}>{t("startsOn")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className={c.field}>{t("endsOn")}<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <div className={c.field}>{t("seasonWho")}
          <div className={c.chips} style={{ margin: 0 }}>
            <button type="button" className={c.chip} aria-pressed={!some} onClick={() => setSome(false)}>{t("allStudents")}</button>
            <button type="button" className={c.chip} aria-pressed={some} onClick={() => setSome(true)}>{t("someCircles")}</button>
          </div>
        </div>
        {some && <div className={s.pickList}>{circles.map((x) => (
          <label key={x.id} className={c.check}><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => setIds(e.target.checked ? [...ids, x.id] : ids.filter((i) => i !== x.id))} />{x.name}</label>
        ))}</div>}
        <p className={c.note}>{t("seasonNote")}</p>
      </div>
    </Modal>
  );
}

// ─────────── الطارئ ───────────

export function EmergencyDialog({ onClose, onStarted }: { onClose: () => void; onStarted: (name: string) => void }) {
  const t = useT("hasad");
  const { rows, failed, reload } = useList<MaraqiStudent>("/api/hasad/emergency");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<MaraqiStudent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    const r = await send("/api/hasad/emergency", "POST", { studentId: picked!.id }, t("failed"));
    setBusy(false);
    if ("error" in r) setError(r.error); else onStarted(picked!.name);
  };
  const shown = rows?.filter((x) => matches(x, q)) ?? [];
  return (
    <Modal open onClose={onClose} title={t("kEMERGENCY")} footer={<>
      <button type="button" className={c.btnDanger} disabled={busy || !picked} onClick={() => void start()}>{t("hold")}</button>
      <button type="button" className={c.btn} onClick={onClose}>{t("cancel")}</button>
    </>}>
      <div className={c.form}>
        <p className={c.note}>{t("emergencyNote")}</p>
        {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
        <label className={c.field}>{t("search")}<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {failed && <p className={c.error} style={{ margin: 0 }}>{t("loadFailed")} <button type="button" className={c.btn} onClick={reload}>{t("retry")}</button></p>}
        {!rows && !failed && <Skeleton height={120} />}
        {rows && shown.length === 0 && <p className={s.note}>{t("noMatch")}</p>}
        <div className={s.pickList} role="radiogroup" aria-label={t("kEMERGENCY")}>{shown.map((x) => (
          <label key={x.id} className={c.check}><input type="radio" name="emergency" checked={picked?.id === x.id} onChange={() => setPicked(x)} /><span>{x.name} <small className={s.note}>{x.circle}</small></span></label>
        ))}</div>
      </div>
    </Modal>
  );
}

// ─────────── تجاوزوا بلا حصاد ───────────

export function Backlog({ onHeld }: { onHeld: (count: number) => void }) {
  const t = useT("hasad"), td = useDataText();
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { rows, failed, reload } = useList<BacklogRow>("/api/hasad/backlog");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hold = async () => {
    setBusy(true); setError(null);
    const r = await send<{ held: number }>("/api/hasad/backlog", "POST", { studentIds: [...picked] }, t("failed"));
    setBusy(false); setAsking(false);
    if ("error" in r) { setError(r.error); return; }
    setPicked(new Set()); reload(); onHeld(r.data.held);
  };
  const shown = rows?.filter((x) => matches(x, q)) ?? [];
  const all = shown.length > 0 && shown.every((x) => picked.has(x.id));
  const toggle = (ids: string[], on: boolean) => { const next = new Set(picked); for (const i of ids) if (on) next.add(i); else next.delete(i); setPicked(next); };
  return (
    <section className={s.card}>
      <p className={s.note}>{t("backlogNote")}</p>
      {error && <p className={c.error} role="alert">{error}</p>}
      {failed && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={reload}>{t("retry")}</button></p>}
      {!rows && !failed && <Skeleton height={200} />}
      {rows?.length === 0 && <p className={c.empty}>{t("backlogEmpty")}</p>}
      {rows && rows.length > 0 && (
        <>
          <label className={c.field} style={{ marginTop: 10 }}>{t("search")}<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label className={c.check} style={{ minHeight: 48 }}><input type="checkbox" checked={all} onChange={(e) => toggle(shown.map((x) => x.id), e.target.checked)} /><b>{t("selectAll")}</b></label>
          {shown.length === 0 && <p className={s.note}>{t("noMatch")}</p>}
          {shown.map((x) => (
            <label key={x.id} className={s.pickRow} data-testid="backlog">
              <input type="checkbox" checked={picked.has(x.id)} onChange={(e) => toggle([x.id], e.target.checked)} />
              <span className={s.grow}><b>{x.name}</b><small>{x.circle} · {fill(t("backlogLine"), { label: td(x.label) })}</small></span>
              <span className={s.pill}>{x.hizbs > 0 ? fill(t("backlogHizbs"), { n: n(x.hizbs) }) : t("kSTAGE")}</span>
            </label>
          ))}
          <div className={s.dock}>
            <div className={s.between} style={{ margin: 0 }}><b>{fill(t("selected"), { n: n(picked.size) })}</b>
              <button type="button" className={c.btnDanger} disabled={picked.size === 0 || busy} onClick={() => setAsking(true)}>{t("hold")}</button></div>
          </div>
        </>
      )}
      <Modal open={asking} onClose={() => setAsking(false)} title={t("hold")} footer={<>
        <button type="button" className={c.btnDanger} disabled={busy} onClick={() => void hold()}>{t("hold")}</button>
        <button type="button" className={c.btn} onClick={() => setAsking(false)}>{t("cancel")}</button>
      </>}>{fill(t("holdAsk"), { n: n(picked.size) })}</Modal>
    </section>
  );
}
