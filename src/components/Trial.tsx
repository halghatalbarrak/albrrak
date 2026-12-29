"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import c from "@/components/ui/manage.module.css";
import chatCss from "@/components/suspension-chat.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, clock, fill, hijriDayMonth } from "@/lib/ui-format";
import type { HeavyAlert, MyTrial, TrialAnswer, TrialChat, TrialRoad } from "@/server/muddakir-trial";

const API = "/api/muddakir/trial";
const ANSWERS: TrialAnswer[] = ["EASY", "MEDIUM", "HEAVY"];
const EVERY_MS = 15_000;
const NONE: MyTrial = { trial: null, welcomeId: null, letter: null, certificateId: null, companionOf: [] };
const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" };
const errorOf = async (res: Response | null): Promise<string | undefined> => ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error;

const Box = ({ title, id, children }: { title: string; id: string; children: ReactNode }) => (
  <section className={c.card} data-testid={id}><h2>{title}</h2>{children}</section>
);
/** بابٌ مطويّ: ما فُرغ منه ويُرجع إليه. */
const Fold = ({ title, id, children }: { title: string; id: string; children: ReactNode }) => (
  <details className={c.card} data-testid={id}><summary style={{ minHeight: 44, display: "flex", alignItems: "center", fontWeight: 700, cursor: "pointer" }}>{title}</summary><div className={c.form}>{children}</div></details>
);

/** الفترة التجريبية حول ورد الحافظ: ما ينتظر منه فعلاً فوقه، والباقي تحته. لا تعطّل الصفحة إن تعذّرت. */
export function TrialHome({ children }: { children: ReactNode }) {
  const t = useT("trial");
  const [data, setData] = useState<MyTrial | null>(null);
  const [answered, setAnswered] = useState<TrialAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await apiFetch(API).catch(() => null);
    if (res?.ok) setData((await res.json().catch(() => null)) as MyTrial | null);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const post = async (body: object): Promise<boolean> => {
    setError(null);
    const res = await apiFetch(API, { method: "POST", body }).catch(() => null);
    if (!res?.ok) setError((await errorOf(res)) ?? t("failed"));
    return !!res?.ok;
  };
  const { trial, letter, welcomeId, certificateId, companionOf } = data?.companionOf ? data : NONE;
  const audio = welcomeId && <audio controls preload="metadata" src={`${API}/welcome/${welcomeId}`} style={{ width: "100%" }} onPlay={() => { if (trial && !trial.welcomeHeard) void post({ action: "heard" }); }} />;
  const mine = letter && <Letter text={letter.text} onSave={async (text) => { const ok = await post({ action: "letter", text }); if (ok) await load(); return ok; }} />;
  const certificate = certificateId && <Certificate id={certificateId} />;

  const top = !!(error || letter?.show || companionOf.length || (trial && ((audio && !trial.welcomeHeard) || trial.question !== null || answered)));
  return <>
    {top && <div className={c.form} style={{ maxWidth: 480, margin: "0 auto 12px" }} data-testid="trial">
      {error && <p role="alert" className={c.error} style={{ margin: 0 }}>{error}</p>}
      {letter?.show && letter.text && <Box id="trial-letter-back" title={t("letterMine")}><p className={c.sub} style={{ margin: 0 }}>{t("letterBack")}</p><p className={c.note} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{letter.text}</p></Box>}
      {companionOf.map((f) => (
        <Box key={f.chat} id="trial-friend" title={t("companion")}>
          <p style={{ margin: 0 }}><Named text={t("companionTo")} name={f.name} /></p>
          {f.remind && <p className={c.note} role="status">{t("companionRemind")}</p>}
          <Chat id={f.chat} fresh={f.fresh} onSent={() => void load()} />
        </Box>
      ))}
      {trial && <>
        {audio && !trial.welcomeHeard && <Box id="trial-welcome" title={t("welcome")}>{audio}</Box>}
        {(trial.question !== null || answered) && (
          <Box id="trial-question" title={t("ask")}>
            {answered ? <p className={c.note} role="status">{t(answered === "HEAVY" ? "thanksHeavy" : "thanks")}</p> : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                {ANSWERS.map((a) => <button key={a} type="button" className={c.btn} onClick={() => void post({ action: "answer", answer: a }).then((ok) => { if (ok) setAnswered(a); })}>{t(a)}</button>)}
              </div>
            )}
          </Box>
        )}
      </>}
    </div>}
    {children}
    <div className={c.form} style={{ maxWidth: 480, margin: "12px auto" }}>
      {trial && <>
        <Box id="trial-road" title={`${t("title")}: ${fill(t("dayOf"), { n: String(trial.day), total: String(trial.days) })}`}>
          <Road road={trial.road} />
          <p style={{ margin: 0, fontSize: 14 }}>{trial.week >= 7 ? t("firstWeekDone") : fill(t("firstWeek"), { n: String(trial.week) })}</p>
          <p className={c.sub} style={{ margin: 0 }}>{t("rankNote")}</p>
        </Box>
        {letter && !letter.text && mine && <Box id="trial-letter" title={t("letterAsk")}>{mine}</Box>}
        {trial.companion && <Box id="trial-companion" title={t("companion")}><p style={{ margin: 0 }}><Named text={t("companionIs")} name={trial.companion.name} /></p><Chat id={trial.companion.chat} fresh={trial.companion.fresh} /></Box>}
        {audio && trial.welcomeHeard && <Fold id="trial-welcome" title={t("welcomeAgain")}>{audio}</Fold>}
        {letter?.text && !letter.show && <Fold id="trial-letter" title={t("letterMine")}>{mine}</Fold>}
      </>}
      {!trial && (certificate || audio || letter?.text) && <Fold id="trial-start" title={certificate ? t("certificate") : t("start")}>{certificate}{audio}{letter?.text && !letter.show && mine}</Fold>}
    </div>
  </>;
}

/** الاسم من البيانات، فلا يُقلَّب مع النصّ. */
function Named({ text, name }: { text: string; name: string }) {
  const td = useDataText();
  const [a, b] = text.split("{name}");
  return <>{a}<b>{td(name)}</b>{b}</>;
}

function Road({ road }: { road: TrialRoad }) {
  const t = useT("trial");
  const { near } = road;
  const stop = (key: string, text: ReactNode, here = false) => (
    <li key={key} style={{ display: "grid", gridTemplateColumns: "20px 1fr", gap: 10, fontWeight: here ? 700 : 400 }}>
      <span aria-hidden style={{ width: 14, height: 14, marginTop: 6, borderRadius: 99, border: "2px solid var(--color-bronze-hover)", background: here ? "var(--color-bronze-hover)" : "transparent" }} />
      <span>{text}</span>
    </li>
  );
  return (
    <ol aria-label={t("road")} style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10, lineHeight: 1.7 }}>
      {stop("here", fill(t("roadHere"), { n: String(road.memorized), total: String(road.total), stage: String(road.stage) }), true)}
      {near && near.faces < road.total && stop("near", <><b>{fill(t("roadNear"), { n: String(near.faces) })}</b><br /><span className={c.sub}>{fill(t("roadLeft"), { n: String(near.left), days: String(near.days) })}</span></>)}
      {stop("stage", fill(t("roadStage"), { stage: String(road.stage) }))}
      {stop("end", t("roadEnd"))}
    </ol>
  );
}

function Letter({ text, onSave }: { text: string | null; onSave: (text: string) => Promise<boolean> }) {
  const t = useT("trial");
  const [draft, setDraft] = useState<string | null>(text === null ? "" : null);
  const [busy, setBusy] = useState(false);
  if (draft === null) return <><p className={c.note} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</p><p className={c.sub} style={{ margin: 0 }}>{t("letterPrivate")}</p><div className={c.acts}><button type="button" className={c.btn} onClick={() => setDraft(text ?? "")}>{t("edit")}</button></div></>;
  return (
    <form className={c.form} onSubmit={(e) => { e.preventDefault(); setBusy(true); void onSave(draft).then((ok) => { setBusy(false); if (ok) setDraft(null); }); }}>
      <label className={c.field}>{t("letterPrivate")}<textarea rows={3} maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
      <div className={c.acts}><button type="submit" className={c.btnPrimary} disabled={busy || (!draft.trim() && !text)}>{t("save")}</button></div>
    </form>
  );
}

function Certificate({ id }: { id: string }) {
  const t = useT("trial");
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const open = async () => {
    setState("busy");
    const res = await apiFetch(`/api/certificates/${id}/image?url=1`).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { url?: string } | null) : null;
    setUrl(json?.url ?? null); setState(json?.url ? "idle" : "failed");
  };
  return <>
    <p style={{ margin: 0 }}>{t("certificateNote")}</p>
    {state === "failed" && <p role="alert" className={c.error} style={{ margin: 0 }}>{t("failed")}</p>}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {url ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={t("certificate")} style={{ width: "100%", height: "auto" }} /></a>
      : <div className={c.acts}><button type="button" className={c.btnPrimary} disabled={state === "busy"} onClick={() => void open()}>{t("certificateOpen")}</button></div>}
  </>;
}

function Chat({ id, fresh, onSent }: { id: string; fresh: number; onSent?: () => void }) {
  const t = useT("trial"), locale = useLocale();
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState<TrialChat | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null), count = useRef(-1);
  const load = useCallback(async () => {
    const res = await apiFetch(`${API}/chat?id=${encodeURIComponent(id)}`).catch(() => null);
    if (!res?.ok) { setError((await errorOf(res)) ?? t("loadFailed")); return; }
    const json = (await res.json()) as TrialChat;
    setError(null); setChat(json);
    if (json.lines.length !== count.current) { count.current = json.lines.length; requestAnimationFrame(() => list.current?.scrollTo(0, list.current.scrollHeight)); }
  }, [id, t]);
  useEffect(() => {
    if (!open) return;
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [open, load]);
  const send = async () => {
    setBusy(true); setError(null);
    const res = await apiFetch(`${API}/chat`, { method: "POST", body: { id, text } }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setError((await errorOf(res)) ?? t("failed")); return; }
    setText(""); await load(); onSent?.();
  };
  return <>
    <div className={c.acts}><button type="button" className={c.btn} aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "chatClose" : "chatOpen")}{!open && fresh > 0 && <span className={`${c.badge} ${c.warn}`} style={{ marginInlineStart: 8 }}>{fresh}</span>}</button></div>
    {open && (
      <div className={chatCss.screen} style={{ borderRadius: 12 }}>
        <ol className={chatCss.lines} ref={list} style={{ maxHeight: 320, minHeight: 120 }}>
          {chat && !chat.lines.length && <li className={chatCss.mark}>{t("chatEmpty")}</li>}
          {chat?.lines.map((l) => (
            <li key={l.id} className={`${chatCss.line} ${l.mine ? chatCss.mine : ""}`} data-line><p>{l.body}</p><small>{hijriDayMonth(makkahDayDate(new Date(l.at)), locale)} · {clock(l.at, locale)}</small></li>
          ))}
        </ol>
        <form className={chatCss.write} onSubmit={(e) => { e.preventDefault(); void send(); }}>
          {error && <p role="alert" className={c.error}>{error}</p>}
          <div className={chatCss.row}>
            <textarea required maxLength={500} rows={1} aria-label={t("chatWrite")} placeholder={`${t("chatWrite")}…`} value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" disabled={busy || !text.trim()}>{t("send")}</button>
          </div>
        </form>
      </div>
    )}
  </>;
}

/** «وجد ورده ثقيلاً» للمشرف ونائبه، إلى أن يضغط «علمت». */
export function TrialAlerts() {
  const t = useT("trial"), td = useDataText(), locale = useLocale();
  const [rows, setRows] = useState<HeavyAlert[]>([]);
  useEffect(() => {
    void apiFetch(`${API}?alerts=1`).then(async (r) => { if (r.ok) setRows(((await r.json()) as { alerts?: HeavyAlert[] }).alerts ?? []); }).catch(() => {});
  }, []);
  const seen = (id: string) => {
    setRows((p) => p.filter((r) => r.id !== id));
    void apiFetch(API, { method: "POST", body: { action: "seen", id } }).catch(() => {});
  };
  return rows.map((r) => (
    <div key={r.id} className={c.note} role="status" data-testid="trial-alert" style={{ ...row, justifyContent: "space-between", marginBottom: 12 }}>
      <span style={{ flex: "1 1 200px" }}>{fill(t("heavyAlert"), { name: td(r.name), date: bothCalendars(r.on, locale) })}</span>
      <button type="button" className={c.btn} onClick={() => seen(r.id)}>{t("seen")}</button>
    </div>
  ));
}
