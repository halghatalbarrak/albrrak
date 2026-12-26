"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, clock } from "@/lib/ui-format";
import type { SuspensionChat as Chat } from "@/server/suspension-chat";
import s from "./suspension-chat.module.css";

const API = "/api/muddakir/quran-day/chat";
const EVERY_MS = 10_000;
const READY = ["chatReady1", "chatReady2", "chatReady3", "chatReady4"] as const;

/**
 * محادثة الموقوف والإدارة، تتحدّث وحدها ما دامت ظاهرة. `id`: تقرؤها الإدارة. وبلا id: الحافظ يقرأ محادثته.
 * والجديد يبقى مميّزاً ما دامت الصفحة مفتوحة. `turn` يزيد فتُعاد قراءتها بعد قرار. `onLoad` يُبلَّغ بها، وnull حين لا محادثة.
 */
export function SuspensionChat({ id, turn = 0, onLoad }: { id?: string; turn?: number; onLoad?: (chat: Chat | null) => void }) {
  const t = useT("listeners"), locale = useLocale();
  const [chat, setChat] = useState<Chat | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrived, setArrived] = useState(false);
  const fresh = useRef(new Set<string>());
  const known = useRef<Set<string> | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const told = useRef(onLoad);
  told.current = onLoad;

  const load = useCallback(async () => {
    const res = await apiFetch(id ? `${API}?id=${encodeURIComponent(id)}` : API).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { chat: Chat | null } | null) : null;
    setFailed(!json);
    if (!json) return;
    const lines = json.chat?.lines ?? [];
    lines.filter((l) => l.fresh).forEach((l) => fresh.current.add(l.id));
    const more = known.current && lines.some((l) => !known.current!.has(l.id));
    if (more && lines.some((l) => !l.mine && !known.current!.has(l.id))) setArrived(true);
    known.current = new Set(lines.map((l) => l.id));
    setChat(json.chat);
    told.current?.(json.chat);
    if (more) requestAnimationFrame(() => end.current?.scrollIntoView({ block: "nearest" }));
  }, [id]);

  useEffect(() => { void load(); }, [load, turn]);
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") void load(); };
    const timer = setInterval(again, EVERY_MS);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [load]);

  const send = async () => {
    setBusy(true); setError(null); setArrived(false);
    const res = await apiFetch(API, { method: "POST", body: { ...(id ? { id } : {}), text } }).catch(() => null);
    setBusy(false);
    if (res?.ok) setText("");
    else setError(((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("failed"));
    void load();
  };

  if (chat === undefined) return failed ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p> : <p className={c.sub}>…</p>;
  if (!chat) return null;
  const when = (iso: string) => `${bothCalendars(makkahDayDate(new Date(iso)), locale)} · ${clock(iso, locale)}`;
  const first = !id && !chat.decision && chat.lines.every((l) => l.kind !== "EXCUSE");

  return (
    <div className={s.chat} data-testid="suspension-chat">
      {chat.lines.length === 0 && id && <p className={c.sub}>{t("chatEmpty")}</p>}
      {chat.lines.length > 0 && (
        <ol className={s.lines}>
          {chat.lines.map((l) => l.kind === "KEPT"
            ? <li key={l.id} className={s.mark}><p>{t("chatKept")}</p><small>{[l.by, when(l.at)].filter(Boolean).join(" · ")}</small></li>
            : (
              <li key={l.id} className={`${(id ? l.from === "ADMIN" : l.mine) ? s.mine : ""} ${fresh.current.has(l.id) ? s.fresh : ""}`}>
                <small>{l.kind === "EXCUSE" ? t(id ? "chatExcuse" : "chatMyExcuse") : l.mine ? t("chatYou") : l.from === "ADMIN" ? l.by ?? t("chatAdmin") : chat.name}</small>
                <p>{l.body}</p>
                <small>{when(l.at)}</small>
              </li>
            ))}
        </ol>
      )}
      <div ref={end} />
      {arrived && <p role="status" className={c.note}>{t("chatArrived")}</p>}
      {chat.decision ? <p className={c.note}>{t("chatClosedNote")}</p> : (
        <form className={c.form} onSubmit={(e) => { e.preventDefault(); void send(); }}>
          {id && (
            <details className={s.ready}>
              <summary>{t("chatReady")}</summary>
              <div>{READY.map((k) => <button key={k} type="button" onClick={(e) => { setText(t(k)); e.currentTarget.closest("details")!.open = false; }}>{t(k)}</button>)}</div>
            </details>
          )}
          {!id && !first && <p className={c.sub}>{t("chatWaiting")}</p>}
          <label className={c.field}>{t(first ? "writeExcuse" : "chatWrite")}<textarea required maxLength={500} rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
          {error && <p role="alert" className={c.error}>{error}</p>}
          <button type="submit" className={c.btnPrimary} disabled={busy || !text.trim()}>{t("send")}</button>
        </form>
      )}
    </div>
  );
}
