"use client";

import { useCallback, useEffect, useState } from "react";
import type { Attendance, LiveBoard, LiveHafiz, LiveView } from "@/server/quran-day-live";
import { Modal, Skeleton } from "@/components/ui";
import type { HasadHistory } from "@/server/muddakir-pledge";
import { HasadHistoryBadges } from "@/components/HasadHistory";
import c from "@/components/ui/manage.module.css";
import { useSegmentText } from "@/components/useSegmentText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fill, num } from "@/lib/ui-format";
import s from "./quran-day.module.css";

const API = "/api/muddakir/quran-day/live";
const REFRESH_MS = 5_000;
const KNOWN = ["quranDayNotReady", "quranDayCannotSend", "quranDayNotOpen"] as const;

/** اليوم الحيّ: التحضير ثمّ الإطلاق، ثمّ اللوحات والانتظار. الأزرار بصلاحيّة من يفتحها، والمنع في الخادم. */
export function LiveDay() {
  const t = useT("listeners"), te = useT("errors");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const segment = useSegmentText();
  const [view, setView] = useState<LiveView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState<LiveHafiz | null>(null);
  const [now, setNow] = useState(0);
  const [past, setPast] = useState<Record<string, HasadHistory>>({});
  const wantsPast = !!view?.manage && !!view.day; // الحصاد الماضي والتعهّد: يُقرآن مرّة، لإدارة المنصّة ومدير مُدَّكِر.
  useEffect(() => {
    if (wantsPast) void apiFetch("/api/muddakir/quran-day/history").then(async (r) => { if (r.ok) setPast(((await r.json()) as { hafiz?: Record<string, HasadHistory> }).hafiz ?? {}); }).catch(() => {});
  }, [wantsPast]);

  const load = useCallback(async () => {
    const res = await apiFetch(API).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as LiveView | null) : null;
    if (json) { setView(json); setNow(Date.now()); }
    return !!json;
  }, []);
  useEffect(() => {
    void load().then((ok) => { if (!ok) setError(t("loadFailed")); });
    const wake = () => { if (document.visibilityState === "visible") void load(); };
    const timer = setInterval(wake, REFRESH_MS);
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", wake); };
  }, [load, t]);

  const act = async (body: object) => {
    setBusy(true); setError(null);
    const res = await apiFetch(API, { method: "POST", body }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as (LiveView & { key?: string }) | null | undefined;
    setBusy(false); setSending(null);
    if (res?.ok && json) { setView(json); setNow(Date.now()); return; }
    const key = KNOWN.find((k) => k === json?.key);
    setError(key ? te(key) : t("failed"));
    void load();
  };

  if (!view) return error ? <p role="alert" className={c.error}>{error} <button type="button" className={c.btn} onClick={() => { setError(null); void load().then((ok) => { if (!ok) setError(t("loadFailed")); }); }}>{t("retry")}</button></p> : <Skeleton height={240} />;
  const { day, manage, boards, hafiz } = view;
  if (!day) return <p className={c.empty}>{t("liveWaitOpen")}</p>;
  const launched = !!day.launchedAt;
  const of = (a: Attendance) => hafiz.filter((h) => h.status === a);
  const here = of("PRESENT"), rest = of("NONE").filter((h) => !h.apology);
  const atBoard = here.filter((h) => h.board !== null);
  const waiting = here.filter((h) => h.board === null && h.done < h.total).sort((a, b) => a.visited.length - b.visited.length);
  const finished = here.filter((h) => h.board === null && h.done === h.total);
  const ready = boards.some((b) => b.status === "READY") && here.some((h) => h.done < h.total);
  const attend = (studentIds: string[], status: Attendance) => void act({ action: "attend", studentIds, status });

  const person = (h: LiveHafiz) => (
    <li key={h.studentId} data-testid="live-hafiz" data-status={h.status}>
      <div className={s.who}>
        <b>{h.name}</b>
        <span className={c.badges}>
          {h.late && <span className={`${c.badge} ${c.warn}`}>{t("liveLate")}</span>}
          {h.apology && h.status !== "PRESENT" && <span className={c.badge}>{t("liveExcused")}</span>}
          {h.pinned !== null && <span className={`${c.badge} ${c.warn}`}>{fill(t("livePinned"), { n: n(h.pinned) })}</span>}
          {h.status === "LEFT" && <span className={c.badge}>{t("aLEFT")}</span>}
        </span>
        {past[h.studentId] && <HasadHistoryBadges history={past[h.studentId]!} absentNow={h.status === "ABSENT"} />}
        <span className={c.sub}>{h.total ? fill(t("liveHizbs"), { a: n(h.done), b: n(h.total) }) : t("noPages")}{h.visited.length > 0 && ` · ${fill(t("liveVisited"), { list: h.visited.map(n).join(" · ") })}`}</span>
      </div>
      <div className={s.marks}>
        {(["PRESENT", "ABSENT"] as const).map((a) => <button key={a} type="button" className={a === "PRESENT" ? s.in : s.out} aria-pressed={h.status === a} aria-label={`${t(`a${a}`)}: ${h.name}`} disabled={busy} onClick={() => attend([h.studentId], h.status === a ? "NONE" : a)}>{t(`a${a}`)}</button>)}
        {launched && h.status === "PRESENT" && <button type="button" className={c.btn} disabled={busy} onClick={() => attend([h.studentId], "LEFT")}>{t("aLEFT")}</button>}
        {launched && manage && h.status === "PRESENT" && h.board === null && h.done < h.total && <button type="button" className={c.btn} disabled={busy} onClick={() => setSending(h)}>{t("liveSend")}</button>}
      </div>
    </li>
  );
  const list = (title: string, rows: LiveHafiz[], id: string) => (
    <section className={c.card} data-testid={id}>
      <h2>{title}</h2>
      {rows.length ? <ul className={s.people}>{rows.map(person)}</ul> : <p className={c.sub}>{t("liveNoOne")}</p>}
    </section>
  );
  const board = (b: LiveBoard) => {
    const mine = b.turn?.studentId ? hafiz.find((h) => h.studentId === b.turn!.studentId) : undefined;
    return (
      <article key={b.listenerId} className={`${c.card} ${s.board}`} data-testid="live-board" data-status={b.turn ? "BUSY" : b.status}>
        <header>
          <b className={s.no} aria-label={b.number ? fill(t("boardNo"), { n: n(b.number) }) : undefined}>{b.number ? n(b.number) : "—"}</b>
          <div><b>{b.name}</b>{manage && b.number && (
            <select aria-label={fill(t("boardNumberOf"), { name: b.name })} value={b.number} disabled={busy} onChange={(e) => void act({ action: "board", listenerId: b.listenerId, number: Number(e.target.value) })}>
              {Array.from({ length: Math.max(boards.length + 5, b.number) }, (_, i) => <option key={i} value={i + 1}>{fill(t("boardNo"), { n: n(i + 1) })}</option>)}
            </select>
          )}</div>
        </header>
        {b.turn ? (
          <div className={s.seat}>
            <b>{b.turn.name ?? t("boardOther")}</b>
            <span>{segment(b.turn.juzs)}</span>
            <div className={s.bar} aria-hidden><i style={{ width: `${b.turn.total ? (b.turn.done / b.turn.total) * 100 : 0}%` }} /></div>
            <span className={c.sub}>{fill(t("liveHizbs"), { a: n(b.turn.done), b: n(b.turn.total) })} · {fill(t("liveSince"), { n: n(Math.max(0, Math.floor((now - Date.parse(b.turn.startedAt)) / 60_000))) })}</span>
            {manage && mine && <div className={c.acts}><button type="button" className={c.btn} disabled={busy} onClick={() => setSending(mine)}>{t("liveMove")}</button><button type="button" className={c.btn} disabled={busy} onClick={() => void act({ action: "end", studentId: mine.studentId })}>{t("liveBack")}</button></div>}
          </div>
        ) : launched && <p className={c.sub}>{t(b.status === "READY" ? "boardFree" : `board${b.status}`)}</p>}
        <div className={s.marks}>
          <button type="button" className={s.in} aria-pressed={b.status === "READY"} aria-label={`${t("aPRESENT")}: ${b.name}`} disabled={busy} onClick={() => void act({ action: "board", listenerId: b.listenerId, status: b.status === "READY" ? "OFF" : "READY" })}>{t("aPRESENT")}</button>
          {b.status !== "OFF" && launched && <button type="button" className={c.btn} aria-pressed={b.status === "PAUSED"} disabled={busy} onClick={() => void act({ action: "board", listenerId: b.listenerId, status: b.status === "PAUSED" ? "READY" : "PAUSED" })}>{t("boardPAUSED")}</button>}
        </div>
      </article>
    );
  };
  const boardsPart = <section aria-label={t("liveListeners")}><h2 className={s.title}>{t("liveListeners")}</h2>{boards.length ? <div className={s.boards}>{boards.map(board)}</div> : <p className={c.empty}>{t("liveNoListeners")}</p>}</section>;

  return (
    <div className={`${c.form} no-print`} data-testid="live-day">
      {error && <p role="alert" className={c.error}>{error}</p>}
      <section className={c.card} data-testid="live-state">
        <div><span className={`${c.badge} ${!launched ? c.warn : day.paused ? c.no : c.ok}`}>{t(!launched ? "livePhasePrep" : day.paused ? "livePhasePaused" : "livePhaseOn")}</span></div>
        <p className={c.sub}>{fill(t("liveCounts"), { here: n(here.length), away: n(of("ABSENT").length), none: n(of("NONE").length) })}</p>
        <p className={c.sub}>{t(!launched ? "liveNote" : day.paused ? "livePausedNote" : "liveNote")}</p>
        <div className={c.acts}>
          {rest.length > 0 && !launched && <button type="button" className={c.btn} disabled={busy} onClick={() => attend(rest.map((h) => h.studentId), "PRESENT")}>{fill(t("liveRest"), { n: n(rest.length) })}</button>}
          {!launched && <button type="button" className={`${c.btnPrimary} ${s.launch}`} disabled={busy || (manage && !ready)} onClick={() => void act({ action: "launch" })}>{t("liveLaunch")}</button>}
          {launched && manage && <button type="button" className={day.paused ? c.btnPrimary : c.btn} disabled={busy} onClick={() => void act({ action: day.paused ? "resume" : "pause" })}>{t(day.paused ? "liveResume" : "livePause")}</button>}
        </div>
        {!launched && manage && !ready && <p className={c.sub}>{t("liveLaunchHint")}</p>}
      </section>
      {!launched ? <>{list(t("liveHafiz"), hafiz, "live-roster")}{boardsPart}</> : (
        <>
          {boardsPart}
          {list(fill(t("liveWaiting"), { n: n(waiting.length) }), waiting, "live-waiting")}
          {atBoard.length > 0 && list(fill(t("liveAtBoards"), { n: n(atBoard.length) }), atBoard, "live-at-board")}
          {finished.length > 0 && list(fill(t("liveFinished"), { n: n(finished.length) }), finished, "live-finished")}
          {list(fill(t("liveAway"), { n: n(hafiz.length - here.length) }), hafiz.filter((h) => h.status !== "PRESENT"), "live-away")}
        </>
      )}
      {sending && (
        <Modal open onClose={() => setSending(null)} title={fill(t("liveSendTitle"), { name: sending.name })}>
          <div className={`${c.form} ${s.page}`}>
            <p className={c.sub}>{t("liveSendNote")}</p>
            {boards.filter((b) => b.status === "READY" && b.turn?.studentId !== sending.studentId).map((b) => (
              <button key={b.listenerId} type="button" className={`${c.btn} ${s.pick}`} disabled={busy} onClick={() => void act({ action: "send", studentId: sending.studentId, listenerId: b.listenerId })}>
                <b>{b.number ? n(b.number) : "—"}</b><span>{b.name}</span>{b.turn && <span className={`${c.badge} ${c.warn}`}>{t("boardBusy")}</span>}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
