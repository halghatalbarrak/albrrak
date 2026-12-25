"use client";

import { useEffect, useRef, useState } from "react";
import type { MarkTap } from "@/components/mushaf/Mushaf";
import { MushafButton } from "@/components/mushaf/MushafButton";
import type { HafizHizb, SessionEvent } from "@/server/quran-day";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { makkahDayDate } from "@/lib/makkah-day";
import { DOUBT_SECONDS, foldHizb, isClosed, liveMarks, MAX_DOUBTS, MAX_ERRORS, type QuranDayType } from "@/lib/muddakir";
import { parsePos, posKey, type MarkKind, type MushafMarkAt } from "@/lib/mushaf/marks";
import { pageOf } from "@/lib/mushaf/pages";
import { useFormat } from "@/i18n/useFormat";
import { fill, num } from "@/lib/ui-format";
import s from "./listener.module.css";

type Emit = (hizb: number, type: QuranDayType, extra?: { targetId?: string; text?: string }) => SessionEvent;
const MARK = { new: "", active: "…", stopped: "✕", done: "✓" } as const;
const stateOf = (events: readonly SessionEvent[], hizb: number) => foldHizb(events.filter((e) => e.hizb === hizb));

/** تسميع حافظٍ في اليوم القرآنيّ: أجزاء محفوظه، وكلّ جزءٍ حزبان، وعدّادا الخطأ والشكّ. */
export function Session({ studentId, name, hizbs, events, emit, onClose, onFinish }: { studentId: string; name: string; hizbs: HafizHizb[]; events: SessionEvent[]; emit: Emit; onClose?: () => void; /** في التوزيع الحيّ: ينهي المقطع فيأتي التالي. */ onFinish?: () => Promise<void> }) {
  const { surahName } = useFormat();
  const t = useT("listeners");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  // يبدأ من حيث توقّف التسميع: آخر حزبٍ بدأ ولم ينتهِ، وإلّا فأوّل ما بقي.
  const [cur, setCur] = useState(() => {
    const open = hizbs.filter((h) => !isClosed(stateOf(events, h.hizb).status)).map((h) => h.hizb);
    return liveMarks(events).filter((e) => open.includes(e.hizb)).at(-1)?.hizb ?? open[0] ?? hizbs[0]!.hizb;
  });
  const [said, setSaid] = useState<string | null>(null);
  const [timer, setTimer] = useState<{ id: string; endsAt: number } | null>(null);
  const [left, setLeft] = useState(DOUBT_SECONDS);
  const [resumed, setResumed] = useState<number | null>(null); // حزبٌ توقّف واختار المسمّع إكماله

  const hizb = hizbs.find((h) => h.hizb === cur) ?? hizbs[0]!;
  const state = stateOf(events, hizb.hizb);
  const going = resumed === hizb.hizb && !state.finished;
  const closed = isClosed(state.status) && !going;
  const juzs = [...new Set(hizbs.map((h) => h.juz))];
  const last = liveMarks(events).filter((e) => e.mine).at(-1);
  const counting = timer && timer.id === state.pending ? timer : null;

  /** ضغطةٌ، ثمّ إن انتهى بها الحزب فالانتقال إلى ما بعده. */
  const press = (type: QuranDayType, targetId?: string) => {
    const next = [...events, emit(hizb.hizb, type, targetId ? { targetId } : {})];
    setSaid(null);
    if (type === "DOUBT") { setTimer({ id: next.at(-1)!.id, endsAt: Date.now() + DOUBT_SECONDS * 1000 }); setLeft(DOUBT_SECONDS); return; }
    settle(next);
  };
  const settle = (next: SessionEvent[]) => {
    const after = stateOf(next, hizb.hizb);
    if (going ? !after.finished : !isClosed(after.status)) return;
    setResumed(null);
    const open = hizbs.filter((h) => !isClosed(stateOf(next, h.hizb).status)).map((h) => h.hizb);
    const to = open.find((h) => h > hizb.hizb) ?? open[0];
    const ended = after.finished ? fill(t("doneMsg"), { n: n(hizb.hizb) }) : fill(t("stoppedMsg"), { n: n(hizb.hizb), e: n(after.errors), d: n(after.doubts) });
    setSaid(`${ended} ${to ? fill(t("movedMsg"), { n: n(to) }) : t(onFinish ? "segmentDone" : "allDone")}`);
    if (to) setCur(to);
  };
  // المصحف: علامات المسمّع هي ضغطاته نفسها بموضعها. «تردد» شكٌّ استدركه، ومن لم يستدرك يُظلَّل «خطأ».
  const missed = new Set(events.filter((e) => e.type === "MISSED").map((e) => e.targetId));
  const placed = liveMarks(events).flatMap((e) => {
    const pos = e.mine ? parsePos(e.text) : null;
    return pos ? [{ id: e.id, ...pos, kind: (e.type === "ERROR" || missed.has(e.id) ? "ERROR" : "HESITATION") as MarkKind }] : [];
  });
  const mark = ({ pos, page, now }: MarkTap) => {
    if (!hizb.ranges.some(([a, b]) => page >= a && page <= b)) return;
    const next = [...events];
    const was = placed.find((p) => posKey(p) === posKey(pos));
    if (was) next.push(emit(hizb.hizb, "UNDO", { targetId: was.id }));
    if (now) {
      const e = emit(hizb.hizb, now === "ERROR" ? "ERROR" : "DOUBT", { text: posKey(pos) });
      next.push(e);
      if (now === "HESITATION") next.push(emit(hizb.hizb, "RECOVERED", { targetId: e.id }));
    }
    setSaid(null);
    settle(next);
  };
  const undo = () => { if (last) { emit(last.hizb, "UNDO", { targetId: last.id }); setCur(last.hizb); setSaid(null); setTimer(null); } };

  // انتهت المهلة ⟵ لم يستدرك.
  const expire = useRef(() => {});
  useEffect(() => { expire.current = () => { if (counting) { setTimer(null); press("MISSED", counting.id); } }; });
  const endsAt = counting?.endsAt;
  useEffect(() => {
    if (!endsAt) return;
    const tick = setInterval(() => {
      const rest = Math.ceil((endsAt - Date.now()) / 1000);
      if (rest > 0) setLeft(rest); else { clearInterval(tick); expire.current(); }
    }, 200);
    return () => clearInterval(tick);
  }, [endsAt]);

  const resolve = (type: "RECOVERED" | "MISSED") => { const id = state.pending!; setTimer(null); press(type, id); };
  const pages = hizb.ranges.map(([a, b]) => (a === b ? fill(t("pageOne"), { from: n(a) }) : fill(t("range"), { from: n(a), to: n(b) }))).join(" · ");
  const status = { new: "sNew", active: "sActive", stopped: "sStopped", done: "sDone" } as const;

  return (
    <div className={s.page}>
      <div className={s.top}>
        <h2>{name}</h2>
        {onClose && <button type="button" className={c.btn} onClick={onClose}>{t("backToList")}</button>}
      </div>
      <div className={s.juzs} role="group" aria-label={fill(t("juz"), { n: "" }).trim()}>
        {juzs.map((j) => <button key={j} type="button" className={c.chip} aria-pressed={j === hizb.juz} disabled={!!counting}
          onClick={() => { const of = hizbs.filter((h) => h.juz === j); setSaid(null); setCur((of.find((h) => !isClosed(stateOf(events, h.hizb).status)) ?? of[0]!).hizb); }}>{fill(t("juz"), { n: n(j) })}</button>)}
      </div>
      <div className={s.hizbs}>
        {[hizb.juz * 2 - 1, hizb.juz * 2].map((h) => {
          const has = hizbs.some((x) => x.hizb === h);
          const st = stateOf(events, h).status;
          return (
            <button key={h} type="button" className={s.hizb} data-status={st} aria-pressed={h === hizb.hizb} disabled={!has || !!counting} onClick={() => { setSaid(null); setCur(h); }}>
              <b>{fill(t("hizb"), { n: n(h) })} {MARK[st]}</b><small>{has ? t(status[st]) : t("notMemorized")}</small>
            </button>
          );
        })}
      </div>
      {said && <p className={c.note} role="status">{said}</p>}
      {onFinish && <Finish done={hizbs.every((h) => isClosed(stateOf(events, h.hizb).status))} busy={!!counting} onFinish={onFinish} />}

      <section className={c.card} data-testid="hizb-card">
        <div className={s.top}>
          <h3>{fill(t("hizb"), { n: n(hizb.hizb) })}</h3>
          <span className={`${c.badge} ${state.status === "done" ? c.ok : state.status === "stopped" ? c.no : ""}`}>{t(status[state.status])}</span>
        </div>
        <p className={c.sub}>{fill(t("hizbFrom"), { surah: surahName(hizb.surah), ayah: n(hizb.ayah), pages })}</p>
        <div className={s.counts}>
          <div data-testid="errors"><span>{t("errors")}</span><b>{fill(t("ofMax"), { n: n(state.errors), max: n(MAX_ERRORS) })}</b></div>
          <div data-testid="doubts"><span>{t("doubts")}</span><b>{fill(t("ofMax"), { n: n(state.doubts), max: n(MAX_DOUBTS) })}</b></div>
        </div>
        <MushafButton className={`${c.btn} ${s.full}`} page={pageOf(hizb.surah, hizb.ayah)} studentId={studentId} day={makkahDayDate(new Date())} onOpen={() => setSaid(null)}
          marking={{ marks: placed satisfies MushafMarkAt[], onTap: mark, closed: said ?? (closed ? t(status[state.status]) : state.pending ? t("unresolved") : null), note: `${fill(t("hizb"), { n: n(hizb.hizb) })} · ${t("errors")} ${n(state.errors)} · ${t("doubts")} ${n(state.doubts)}` }} />
        {closed && !state.finished && <button type="button" className={`${c.btnPrimary} ${s.full}`} onClick={() => { setSaid(null); setResumed(hizb.hizb); }}>{t("resumeHizb")}</button>}
        {state.status === "stopped" && <p className={c.sub}>{t(state.finished ? "heardWhole" : "resumeNote")}</p>}
        {!closed && (state.pending ? (
          <div className={s.wait}>
            {counting ? <p><output data-testid="countdown">{n(left)}</output> {t("seconds")} · {t("waiting")}</p> : <p>{t("unresolved")}</p>}
            <div className={s.press}>
              <button type="button" className={s.good} onClick={() => resolve("RECOVERED")}>{t("recovered")}</button>
              <button type="button" className={s.bad} onClick={() => resolve("MISSED")}>{t("missed")}</button>
            </div>
          </div>
        ) : (
          <>
            <div className={s.press}>
              <button type="button" className={s.bad} onClick={() => press("ERROR")}>{t("error")}</button>
              <button type="button" className={s.doubt} onClick={() => press("DOUBT")}>{t("doubt")}</button>
            </div>
            <button type="button" className={`${c.btnPrimary} ${s.full}`} onClick={() => press("DONE")}>{t("finishHizb")}</button>
          </>
        ))}
        <button type="button" className={`${c.btn} ${s.full}`} disabled={!last} title={last ? undefined : t("undoNone")} onClick={undo}>{t("undo")}</button>
        <Note key={hizb.hizb} saved={state.note} onSave={(text) => void emit(hizb.hizb, "NOTE", { text })} />
      </section>
    </div>
  );
}

function Finish({ done, busy, onFinish }: { done: boolean; busy: boolean; onFinish: () => Promise<void> }) {
  const t = useT("listeners");
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const go = async () => { setSending(true); await onFinish(); setSending(false); setAsking(false); };
  if (done) return <button type="button" className={`${c.btnPrimary} ${s.full} ${s.next}`} disabled={sending} onClick={() => void go()}>{t("finishTurn")}</button>;
  if (!asking) return <button type="button" className={c.btn} disabled={busy} onClick={() => setAsking(true)}>{t("finishEarly")}</button>;
  return (
    <div className={c.note} role="group">
      <p>{t("finishEarlyAsk")}</p>
      <div className={c.acts}>
        <button type="button" className={c.btnPrimary} disabled={sending} onClick={() => void go()}>{t("finishYes")}</button>
        <button type="button" className={c.btn} onClick={() => setAsking(false)}>{t("cancel")}</button>
      </div>
    </div>
  );
}

function Note({ saved, onSave }: { saved: string; onSave: (text: string) => void }) {
  const t = useT("listeners");
  const [typed, setTyped] = useState<string | null>(null); // null: لم يُكتب شيء، فتظهر المحفوظة ولو جاءت من مسمّعٍ آخر
  const text = typed ?? saved;
  const changed = text.trim() !== saved;
  // ما كُتب يُحفظ عند الانتقال من الحقل أو من الحزب، ولو لم يُضغط الزرّ.
  const leave = useRef(() => {});
  const save = () => { if (changed) onSave(text.trim()); setTyped(null); };
  useEffect(() => { leave.current = () => { if (changed) onSave(text.trim()); }; });
  useEffect(() => () => leave.current(), []);
  return (
    <div className={s.note}>
      <label className={c.field}>{t("note")}<textarea rows={2} maxLength={500} value={text} onChange={(e) => setTyped(e.target.value)} onBlur={save} /></label>
      {changed && <button type="button" className={c.btn} onClick={save}>{t("saveNote")}</button>}
    </div>
  );
}
