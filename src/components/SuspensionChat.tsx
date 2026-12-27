"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Arrow } from "@/components/ui/Arrow";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { clock, hijriDayMonth, weekday } from "@/lib/ui-format";
import type { ChatLine, SuspensionChat as Chat } from "@/server/suspension-chat";
import s from "./suspension-chat.module.css";

const API = "/api/muddakir/quran-day/chat";
const EVERY_MS = 10_000;
const READY = ["chatReady1", "chatReady2", "chatReady3"] as const;

/**
 * محادثة الموقوف والإدارة، تتحدّث وحدها ما دامت ظاهرة. `id`: تقرؤها الإدارة. وبلا id: الحافظ يقرأ محادثته.
 * `turn` يزيد فتُعاد قراءتها بعد قرار. `onLoad` يُبلَّغ بها، وnull حين لا محادثة.
 * `head` ترويستها، و`intro` سطرٌ فوق الرسائل، و`foot` ما تحت الكتابة قبل القرار.
 */
export function SuspensionChat({ id, turn = 0, onLoad, head, intro, foot }: { id?: string; turn?: number; onLoad?: (chat: Chat | null) => void; head?: ReactNode; intro?: ReactNode; foot?: ReactNode }) {
  const t = useT("listeners"), locale = useLocale();
  const [chat, setChat] = useState<Chat | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrived, setArrived] = useState(false);
  const known = useRef<Set<string> | null>(null);
  const list = useRef<HTMLOListElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const told = useRef(onLoad);
  told.current = onLoad;

  const load = useCallback(async () => {
    const res = await apiFetch(id ? `${API}?id=${encodeURIComponent(id)}` : API).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { chat: Chat | null } | null) : null;
    setFailed(!json);
    if (!json) return;
    const lines = json.chat?.lines ?? [];
    const more = !known.current || lines.some((l) => !known.current!.has(l.id));
    if (known.current && lines.some((l) => !l.mine && !known.current!.has(l.id))) setArrived(true);
    known.current = new Set(lines.map((l) => l.id));
    setChat(json.chat);
    told.current?.(json.chat);
    if (more) requestAnimationFrame(() => list.current?.scrollTo(0, list.current.scrollHeight));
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

  const lines = chat?.lines ?? [];
  const first = !id && !!chat && !chat.decision && lines.every((l) => l.kind !== "EXCUSE");
  const day = (iso: string) => makkahDayDate(new Date(iso));
  const whose = (l: ChatLine) => l.kind === "EXCUSE" ? t(id ? "chatExcuse" : "chatYou") : l.from === "HAFIZ" ? t(id ? "chatStudent" : "chatYou") : id ? (l.mine ? t("chatYou") : l.by ?? t("chatAdmin")) : t("chatAdmin");

  const view = (
    <section className={`${s.screen} ${id ? s.full : s.panel}`} data-testid="suspension-chat">
      {head}
      <ol className={s.lines} ref={list}>
        {intro && <li className={s.mark}>{intro}</li>}
        {chat === undefined && (failed ? <li className={s.mark} role="alert">{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></li> : <li className={s.mark}>…</li>)}
        {chat && id && lines.length === 0 && <li className={s.mark}>{t("chatEmpty")}</li>}
        {lines.map((l, i) => (
          <Fragment key={l.id}>
            {(i === 0 || day(lines[i - 1]!.at) !== day(l.at)) && <li className={s.day}>{weekday(day(l.at), locale)} {hijriDayMonth(day(l.at), locale)}</li>}
            {l.kind === "KEPT" ? <li className={s.mark} data-line title={l.by ?? undefined}>{t("chatKept")}{l.by && <> · {l.by}</>}</li> : (
              <li className={`${s.line} ${(id ? l.from === "ADMIN" : l.mine) ? s.mine : ""}`} data-line title={l.by ?? undefined}>
                <p>{l.body}</p>
                <small>{whose(l)} · {clock(l.at, locale)}</small>
              </li>
            )}
          </Fragment>
        ))}
      </ol>
      {chat && (chat.decision ? <div className={s.write}><p className={c.note}>{t("chatClosedNote")}</p></div> : (
        <form className={s.write} onSubmit={(e) => { e.preventDefault(); void send(); }}>
          {arrived && <p role="status" className={c.sub}>{t("chatArrived")}</p>}
          {error && <p role="alert" className={c.error}>{error}</p>}
          {id && <div className={s.chips}>{READY.map((k) => <button key={k} type="button" onClick={() => { setText(t(k)); box.current?.focus(); }}>{t(k)}</button>)}</div>}
          <div className={s.row}>
            <textarea ref={box} required maxLength={500} rows={1} aria-label={t(first ? "writeExcuse" : "chatWrite")} placeholder={`${t(first ? "writeExcuse" : id ? "chatWrite" : "chatReply")}…`} value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" disabled={busy || !text.trim()}>{t("send")}</button>
          </div>
        </form>
      ))}
      {chat && !chat.decision && foot}
    </section>
  );
  // شاشة الإدارة خارج .appshell-main: داخلها تعلوها ترويسة المنصّة.
  return id ? createPortal(view, document.body) : view;
}

/** ترويسة المحادثة: صاحبها، وسطرٌ عنه، وحاله. */
export function ChatHead({ title, sub, state, onBack }: { title: string; sub?: string; state?: string; onBack?: () => void }) {
  const t = useT("listeners");
  return (
    <header className={s.head}>
      <div><h2>{title}</h2>{sub && <p>{sub}</p>}{state && <span className={s.state}>{state}</span>}</div>
      {onBack && <button type="button" className={s.back} aria-label={t("chatBack")} onClick={onBack}><Arrow back /></button>}
    </header>
  );
}

/** القرارات الثلاثة أسفل المحادثة. */
export function ChatDecision({ busy, error, onRestore, onKeep, expelHref }: { busy: boolean; error: ReactNode; onRestore: () => void; onKeep: () => void; expelHref: string }) {
  const t = useT("listeners");
  return (
    <div className={s.foot} data-testid="chat-decision">
      <h3>{t("chatDecide")}</h3>
      {error}
      <div className={s.decide}>
        <button type="button" className={s.yes} disabled={busy} onClick={onRestore}>{t("restore")}</button>
        <button type="button" disabled={busy} onClick={onKeep}>{t("chatKeep")}</button>
        <Link className={s.no} href={expelHref}>{t("expel")}</Link>
      </div>
    </div>
  );
}
