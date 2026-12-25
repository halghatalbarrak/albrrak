"use client";
/* eslint-disable @next/next/no-img-element -- صورة الوجه أصلٌ ثابتٌ من CDN (WebP)؛ لا يحتاج تحسين next/image. */

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_ATTEMPTS, type HasadKind } from "@/lib/hasad-rating";
import { gradeScope, stepOfAyah, type FindingError, type Findings, type ScopeStep } from "@/server/hasad-scope";
import type { FaceView } from "@/server/mushaf";
import type { MarkTap } from "@/components/mushaf/Mushaf";
import { MushafButton } from "@/components/mushaf/MushafButton";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { posKey, type MushafMarkAt } from "@/lib/mushaf/marks";
import { fill, num } from "@/lib/ui-format";
import s from "./hasad.module.css";

export interface SessionOutcome { rank: "EXCELLENT" | "PASS" | "FAIL"; next: "OPEN" | "AWAITING_APPROVAL" | "RETRY" | "RESTART" | "DRAW"; penalty: number }
export interface SessionProps {
  kind: HasadKind; studentId: string; name: string; scope: string;
  /** المحاولة من ثلاث. وليست للقرعة. */
  attemptNo?: number;
  /** الأوجه بترتيب السماع. وما لا أجزاء له (القرعة) يُسمَع كلّه. */
  steps: ScopeStep[];
  position: number; reached: number; findings: Findings; sessionEnds: number[]; sessionNo: number;
  /** يحفظ التقدّم. وليس للقرعة. */
  onSave?: (position: number, f: Findings) => Promise<boolean>;
  /** يختم، ويعيد النتيجة أو سبب الرفض. */
  onFinish: (position: number, f: Findings) => Promise<SessionOutcome | string>;
  onClose: () => void;
}
type ErrorType = FindingError["errorType"];
const ERROR_TYPES: ErrorType[] = ["WORD", "LETTER", "FORGOTTEN_AYAH"];
const SAVE_AFTER_MS = 700;
type Polygon = { surahNumber: number; ayahNumber: number; polygon: string };

/** جلسة الحصاد: وجهٌ بعد وجهٍ بترتيب الحفظ، وزرّان: «خطأ» و«تردّد». */
export function Session(p: SessionProps) {
  const { steps, onSave } = p;
  const t = useT("hasad");
  const locale = useLocale();
  const { surahName } = useFormat();
  const n = (x: number) => num(x, locale);
  const [cur, setCur] = useState(p.position);
  const [reached, setReached] = useState(p.reached);
  const [found, setFound] = useState<Findings>(p.findings);
  const [past, setPast] = useState<Findings[]>([]);
  const [picking, setPicking] = useState<ErrorType | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saving" | "savedLive" | "notSaved" | null>(null);
  const [outcome, setOutcome] = useState<SessionOutcome | null>(null);

  // الحفظ متتابع: لا يسبق قديمٌ جديداً، ولا يُرسَل بعد الختم.
  const latest = useRef({ cur, found });
  latest.current = { cur, found };
  const chain = useRef(Promise.resolve(true));
  const closed = useRef(false);
  const flush = useCallback(() => {
    if (!onSave) return Promise.resolve(true);
    chain.current = chain.current.then(async () => {
      if (closed.current) return true;
      setSaveState("saving");
      const ok = await onSave(latest.current.cur, latest.current.found);
      setSaveState(ok ? "savedLive" : "notSaved");
      return ok;
    });
    return chain.current;
  }, [onSave]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const timer = setTimeout(() => void flush(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [cur, found, flush]);

  const step = steps[cur];
  const last = steps.length - 1;
  const rank = gradeScope(steps, found).rank;
  const canFinish = reached >= last || rank === "FAIL";
  const here = { errors: found.errors.filter((e) => e.step === cur), hesitations: found.hesitations.filter((h) => h.step === cur) };
  // و`past` ما رُصد قبل كلّ ضغطة، لزرّ «تراجع».
  const change = (next: Findings) => { setPast([...past, found]); setFound(next); };
  const go = (i: number) => { setCur(i); setReached(Math.max(reached, i)); setPicking(null); };

  // المصحف: الكلمة «خطأ كلمة»، والآية «آية منسيّة». وتُحسب مع ما يُرصد بالزرّين.
  const marks: MushafMarkAt[] = [
    ...found.errors.flatMap((e) => (e.word === undefined ? [] : [{ surah: e.surah, ayah: e.ayah, word: e.word, kind: "ERROR" as const }])),
    ...found.hesitations.flatMap((h) => (h.word === undefined ? [] : [{ surah: h.surah!, ayah: h.ayah!, word: h.word, kind: "HESITATION" as const }])),
  ];
  /** وجه هذه الصفحة في النطاق: الأقرب إلى المفتوح، ولا يُقفَز ما لم يُسمَع. */
  const stepOfPage = (page: number) => steps.reduce((best, x, i) => (x.page === page && i <= reached + 1 && (best < 0 || Math.abs(i - cur) < Math.abs(best - cur)) ? i : best), -1);
  const mark = ({ pos, page, now }: MarkTap) => {
    const i = step.parts.length ? stepOfAyah(steps, pos.surah, pos.ayah) : stepOfPage(page);
    if (i < 0) return;
    const at = (x: { surah?: number; ayah?: number; word?: number }) => x.word !== undefined && posKey(x as typeof pos) === posKey(pos);
    change({
      errors: [...found.errors.filter((e) => !at(e)), ...(now === "ERROR" ? [{ step: i, errorType: pos.word ? "WORD" as const : "FORGOTTEN_AYAH" as const, ...pos }] : [])],
      hesitations: [...found.hesitations.filter((h) => !at(h)), ...(now === "HESITATION" ? [{ step: i, ...pos }] : [])],
    });
  };

  const leave = async () => {
    if (!onSave) { p.onClose(); return; }
    setBusy(true);
    const ok = await flush();
    setBusy(false);
    if (ok) p.onClose();
  };
  const finish = async () => {
    setBusy(true); setError(null);
    await chain.current;
    closed.current = true;
    const r = await p.onFinish(cur, found);
    setBusy(false); setAsking(false);
    if (typeof r === "string") { closed.current = false; setError(r); return; }
    setOutcome(r);
    window.scrollTo({ top: 0 });
  };

  const attempt = p.attemptNo && <span className={s.pill} data-testid="attempt">{fill(t("attemptOf"), { a: n(p.attemptNo), b: n(MAX_ATTEMPTS) })}</span>;

  if (outcome) {
    const ok = outcome.rank !== "FAIL";
    return (
      <section className={`${s.card} ${s.result}`}>
        <h2>{fill(t("resultOf"), { name: p.name })}</h2>
        <p className={s.note}>{t(`k${p.kind}`)} · {p.scope}</p>
        <strong className={`${s.rank} ${ok ? s.good : s.bad}`} data-testid="official">{t(`g${outcome.rank}`)}</strong>
        {attempt}
        <div className={s.totals}>
          <div>{t("totalErrors")}<b>{n(found.errors.length)}</b></div>
          <div>{t("totalHes")}<b>{n(found.hesitations.length)}</b></div>
        </div>
        <p className={s.next}>{t(`next${outcome.next}`)}{outcome.penalty > 0 && <> {fill(t("penaltyTaken"), { n: n(outcome.penalty) })}</>}</p>
        <button type="button" className={`${c.btn} ${s.go} ${s.wide}`} onClick={p.onClose}>{t("done")}</button>
      </section>
    );
  }

  const ends = p.sessionEnds.indexOf(cur);
  return (
    <section className={`${s.card} ${s.sess}`}>
      <div className={s.top}>
        <div className={s.grow}><h2>{p.name}</h2><p className={s.note}>{t(`k${p.kind}`)} · {p.scope}</p></div>
        {attempt}
      </div>
      <div className={s.bar} role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={cur + 1} aria-label={fill(t("faceOf"), { a: n(cur + 1), b: n(steps.length) })}><i style={{ width: `${((cur + 1) / steps.length) * 100}%` }} /></div>
      <div className={s.between} style={{ marginTop: 0 }}>
        <b>{fill(t("faceOf"), { a: n(cur + 1), b: n(steps.length) })}</b>
        {p.sessionEnds.length > 1 && <span className={s.note}>{fill(t("sessionOf"), { a: n(p.sessionEnds.findIndex((e) => cur <= e) + 1), b: n(p.sessionEnds.length) })}</span>}
        <span className={`${s.pill} ${rank === "FAIL" ? s.bad : s.good}`} data-testid="live">{t(`g${rank}`)}</span>
      </div>
      <p className={s.where} data-testid="where">
        {step.parts.map((x) => fill(t("range"), { surah: surahName(x.surah), a: n(x.from), b: n(x.to) })).join(" · ")}{step.parts.length > 0 && " · "}{fill(t("page"), { n: n(step.page) })}
      </p>

      <Face page={step.page} step={step} picking={picking} setPicking={setPicking} marked={here.errors}
        onPick={(a) => { change({ ...found, errors: [...found.errors, { step: cur, errorType: picking!, ...a }] }); setPicking(null); }} />
      <MushafButton page={step.page} studentId={p.studentId} day={makkahDayDate(new Date())} marking={{ marks, onTap: mark }}
        onPage={(page) => { const i = stepOfPage(page); if (i >= 0 && i !== cur) go(i); }} />

      {ends >= 0 && ends < p.sessionEnds.length - 1 && <p className={c.note} role="status">{fill(t("sessionEnd"), { a: n(ends + 1) })}</p>}
      {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
      {saveState === "notSaved" && <p className={c.error} role="alert" style={{ margin: 0 }}>{t("notSaved")} <button type="button" className={c.btn} onClick={() => void flush()}>{t("retry")}</button></p>}

      <div className={s.dock}>
        <div className={s.marksRow}>
          <button type="button" className={s.mistake} aria-expanded={picking !== null} onClick={() => setPicking(picking ? null : "WORD")}>{t("error")}<output>{n(here.errors.length)}</output></button>
          <button type="button" className={s.pause} onClick={() => change({ ...found, hesitations: [...found.hesitations, { step: cur }] })}>{t("hesitation")}<output>{n(here.hesitations.length)}</output></button>
          <button type="button" className={c.btn} disabled={past.length === 0} onClick={() => { setFound(past.at(-1)!); setPast(past.slice(0, -1)); }}>{t("undo")}</button>
        </div>
        <div className={s.stepRow}>
          <button type="button" className={c.btn} disabled={cur === 0} onClick={() => go(cur - 1)}>{t("prevFace")}</button>
          {cur < last && <button type="button" className={`${c.btn} ${s.go}`} onClick={() => go(cur + 1)}>{t("nextFace")}</button>}
          {(cur === last || rank === "FAIL") && <button type="button" className={cur === last ? `${c.btn} ${s.go}` : c.btnDanger} disabled={!canFinish || busy} onClick={() => setAsking(true)}>{t(cur === last ? "finish" : "finishEarly")}</button>}
        </div>
      </div>
      <p className={s.note}>{t("threeRule")}</p>
      <div className={s.between}>
        <button type="button" className={c.btn} disabled={busy} onClick={() => void leave()}>{t(onSave ? "later" : "back")}</button>
        <span className={s.note} aria-live="polite">{saveState && saveState !== "notSaved" ? t(saveState) : ""}</span>
      </div>

      <Modal open={asking} onClose={() => setAsking(false)} title={t("finish")} footer={<>
        <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void finish()}>{t("finish")}</button>
        <button type="button" className={c.btn} disabled={busy} onClick={() => setAsking(false)}>{t("cancel")}</button>
      </>}>{fill(t("finishAsk"), { rank: t(`g${rank}`) })}</Modal>
    </section>
  );
}

/** صورة الوجه مع تظليل آيات الخطأ، وقائمة آياته حين يُرصد خطأ (الخطأ يُسجَّل عند آيةٍ بعينها). */
function Face({ page, step, picking, setPicking, marked, onPick }: {
  page: number; step: ScopeStep; picking: ErrorType | null; setPicking: (k: ErrorType | null) => void; marked: { surah: number; ayah: number }[]; onPick: (a: { surah: number; ayah: number }) => void;
}) {
  const { surahName } = useFormat();
  const t = useT("hasad");
  const locale = useLocale();
  const [face, setFace] = useState<FaceView | null>(null);
  const [failed, setFailed] = useState(false);
  const [polygons, setPolygons] = useState<Polygon[]>([]);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false); setFace(null); setPolygons([]);
    void (async () => {
      const res = await apiFetch(`/api/mushaf/faces/${page}`).catch(() => null);
      const f = res?.ok ? ((await res.json()) as FaceView) : null;
      if (!live) return;
      if (!f) { setFailed(true); return; }
      setFace(f);
      const list = await fetch(f.polygonsUrl).then((r) => r.json() as Promise<Polygon[]>).catch(() => []);
      if (live) setPolygons(list);
    })();
    return () => { live = false; };
  }, [page, tries]);

  // آيات ما يُسمَع من هذا الوجه وحدها. ولا تنتظر الصورة.
  const ayahs = step.parts.length
    ? step.parts.flatMap((x) => Array.from({ length: x.to - x.from + 1 }, (_, i) => ({ surah: x.surah, ayah: x.from + i })))
    : face?.ayahs.map(({ surah, ayah }) => ({ surah, ayah })) ?? [];
  const vb = face?.polygonViewBox;
  return (
    <>
      <div className={s.mushaf}>
        {failed ? <p>{t("faceFailed")} <button type="button" className={c.btn} onClick={() => setTries(tries + 1)}>{t("retry")}</button></p>
          : !face ? <p>{t("faceLoading")}</p>
          : <img src={face.imageUrl} alt={t("faceAlt")} onError={() => setFailed(true)} />}
        {!failed && vb && (
          <svg viewBox={`0 0 ${vb.width} ${vb.height}`} preserveAspectRatio="none" aria-hidden>
            {polygons.filter((x) => marked.some((m) => m.surah === x.surahNumber && m.ayah === x.ayahNumber)).map((x, i) => (
              <path key={i} d={x.polygon} fill="var(--color-error-fill)" stroke="var(--color-error-stroke)" strokeWidth={0.6} />
            ))}
          </svg>
        )}
      </div>
      <Modal open={picking !== null} onClose={() => setPicking(null)} title={t("pickAyah")}>
        <div className={c.chips}>
          {ERROR_TYPES.map((k) => <button key={k} type="button" className={c.chip} aria-pressed={picking === k} onClick={() => setPicking(k)}>{t(`c${k}`)}</button>)}
        </div>
        {ayahs.length === 0 && <p className={s.note}>{t(failed ? "faceFailed" : "faceLoading")}</p>}
        {[...new Set(ayahs.map((a) => a.surah))].map((x) => (
          <div key={x} className={s.ayahs} role="group" aria-label={surahName(x)}>
            <h3>{surahName(x)}</h3>
            {ayahs.filter((a) => a.surah === x).map((a) => <button key={a.ayah} type="button" className={s.num} onClick={() => onPick(a)}>{num(a.ayah, locale)}</button>)}
          </div>
        ))}
      </Modal>
    </>
  );
}
