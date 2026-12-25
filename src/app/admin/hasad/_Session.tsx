"use client";
/* eslint-disable @next/next/no-img-element -- صورة الوجه أصلٌ ثابتٌ من CDN (WebP)؛ لا يحتاج تحسين next/image. */

import { useEffect, useMemo, useState } from "react";
import { HASAD_COUNTERS, rateFace, worstRating, type FaceCounts, type HasadCounter, type HasadDecisionKey, type HasadKind, type HasadSettings, type RestartFrom } from "@/lib/hasad-rating";
import { aggregateExamRanks, gradeHizbHarvest } from "@/server/hasad-grading";
import type { FaceView } from "@/server/mushaf";
import { Modal } from "@/components/ui";
import type { MarkTap } from "@/components/mushaf/Mushaf";
import { MushafButton } from "@/components/mushaf/MushafButton";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { posKey, type MushafMarkAt } from "@/lib/mushaf/marks";
import { useFormat } from "@/i18n/useFormat";
import { fill, num } from "@/lib/ui-format";
import s from "./hasad.module.css";

/** وجهٌ في الجلسة. group: رقم حزبه في حصاد المرحلة، و٠ في غيره. */
export interface SessionFace { page: number; group: number; label: string }
type ErrorType = Exclude<HasadCounter, "HESITATION">;
interface Err { face: number; group: number; pageNo: number; errorType: ErrorType; surah: number; ayah: number; word?: number }
interface Hes { face: number; group: number; faceNo: number; surah?: number; ayah?: number; word?: number }
export interface SessionResult { errors: Err[]; hesitations: Hes[]; decision: HasadDecisionKey; restartFrom?: RestartFrom }
interface Polygon { surahNumber: number; ayahNumber: number; polygon: string }

const RATING_CLASS = [s.good, s.good, s.wait, s.bad];
/** القائمة بلا آخر عنصرٍ يطابق. */
const dropLast = <T,>(list: T[], test: (x: T) => boolean): T[] => { const at = list.map(test).lastIndexOf(true); return list.filter((_, i) => i !== at); };

/** جلسة الحصاد: شريط الأوجه، وأربعة عدّادات، وتقديرٌ لحظيّ، ثمّ النتيجة والقرار الإلزاميّ. */
export function Session({ kind, studentId, name, scope, faces, settings, restartOptions, submit, onClose, onSaved }: {
  kind: HasadKind; studentId?: string; name: string; scope: string; faces: SessionFace[]; settings: HasadSettings; restartOptions: readonly RestartFrom[];
  submit: (r: SessionResult) => Promise<Response>; onClose: () => void; onSaved: () => void;
}) {
  const t = useT("hasad");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [cur, setCur] = useState(0);
  const [heard, setHeard] = useState<ReadonlySet<number>>(new Set([0]));
  const [errors, setErrors] = useState<Err[]>([]);
  const [hes, setHes] = useState<Hes[]>([]);
  const [picking, setPicking] = useState<ErrorType | null>(null);
  const [done, setDone] = useState(false);
  const [decision, setDecision] = useState<HasadDecisionKey | null>(null);
  const [from, setFrom] = useState<RestartFrom>(restartOptions[0]);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const all: FaceCounts[] = faces.map(() => ({ WORD: 0, LETTER: 0, FORGOTTEN_AYAH: 0, HESITATION: 0 }));
    for (const e of errors) all[e.face][e.errorType]++;
    for (const h of hes) all[h.face].HESITATION++;
    return all;
  }, [faces, errors, hes]);
  const ratings = counts.map((x) => rateFace(x, settings));
  const worst = worstRating(ratings);
  const total = (k: HasadCounter) => counts.reduce((sum, x) => sum + x[k], 0);
  // المرتبة المعتمدة بالحكم ٧: لكلّ حزبٍ مرتبته، والنهائيّة أدناها.
  const groups = [...new Set(faces.map((f) => f.group))];
  const official = aggregateExamRanks(groups.map((g) => gradeHizbHarvest({
    errors: errors.filter((e) => e.group === g).map((e) => ({ faceNo: e.pageNo, errorType: e.errorType })),
    hesitations: hes.filter((h) => h.group === g),
  }).rank)).finalRank;

  const face = faces[cur];
  const go = (i: number) => { setCur(i); setHeard((h) => new Set(h).add(i)); setPicking(null); };
  const canFinish = heard.size === faces.length || official === "FAIL";
  const add = (k: HasadCounter) => {
    if (k === "HESITATION") setHes([...hes, { face: cur, group: face.group, faceNo: face.page }]);
    else setPicking(picking === k ? null : k);
  };
  const remove = (k: HasadCounter) => {
    if (k === "HESITATION") setHes(dropLast(hes, (h) => h.face === cur));
    else setErrors(dropLast(errors, (e) => e.face === cur && e.errorType === k));
  };
  const pick = (a: { surah: number; ayah: number }) => {
    setErrors([...errors, { face: cur, group: face.group, pageNo: face.page, errorType: picking!, ...a }]);
    setPicking(null);
  };
  // المصحف: الكلمة «خطأ كلمة»، والآية «آية منسيّة»، والتردّد لوجهه. تُحسب في العدّادات نفسها.
  const marks: MushafMarkAt[] = [
    ...errors.flatMap((e) => (e.word === undefined ? [] : [{ surah: e.surah, ayah: e.ayah, word: e.word, kind: "ERROR" as const }])),
    ...hes.flatMap((h) => (h.word === undefined ? [] : [{ surah: h.surah!, ayah: h.ayah!, word: h.word, kind: "HESITATION" as const }])),
  ];
  // صفحةٌ بين حزبين: المفتوح منهما أولى بها.
  const faceAt = (page: number) => { const here = faces.findIndex((f) => f.page === page && f.group === face.group); return here >= 0 ? here : faces.findIndex((f) => f.page === page); };
  const mark = ({ pos, page, now }: MarkTap) => {
    const i = faceAt(page);
    if (i < 0) return;
    const at = (x: { surah?: number; ayah?: number; word?: number }) => x.word !== undefined && posKey(x as typeof pos) === posKey(pos);
    const f = faces[i];
    setErrors([...errors.filter((e) => !at(e)), ...(now === "ERROR" ? [{ face: i, group: f.group, pageNo: f.page, errorType: pos.word ? "WORD" as const : "FORGOTTEN_AYAH" as const, ...pos }] : [])]);
    setHes([...hes.filter((h) => !at(h)), ...(now === "HESITATION" ? [{ face: i, group: f.group, faceNo: f.page, ...pos }] : [])]);
  };
  const finish = () => {
    setPicking(null); setDone(true);
    if (errors.length === 0 && from === "WORST_HIZB") setFrom(restartOptions.find((o) => o !== "WORST_HIZB")!);
    window.scrollTo({ top: 0 });
  };
  const save = async () => {
    if (!decision) return;
    setBusy(true); setError(null);
    const res = await submit({ errors, hesitations: hes, decision, restartFrom: decision === "RESTART" ? from : undefined }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onSaved(); return; }
    setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("failed"));
  };

  const totals = <div className={s.totals}>{HASAD_COUNTERS.map((k) => <div key={k}>{t(`s${k}`)}<b>{n(total(k))}</b></div>)}</div>;
  const badge = (r: number) => <span className={`${s.pill} ${RATING_CLASS[r]}`}>{t(`r${r}`)}</span>;
  const officialBadge = <span className={`${s.pill} ${official === "FAIL" ? s.bad : s.good}`} data-testid="official">{t(`g${official}`)}</span>;

  if (done) {
    const suggested: HasadDecisionKey = worst <= 1 && official !== "FAIL" ? "CONTINUE" : "RESTART";
    return (
      <section className={`${s.card} ${s.result}`}>
        <div className={s.top}><h2>{fill(t("resultOf"), { name })}</h2>{badge(worst)}</div>
        <p className={s.note}>{scope} · {t("examinerYou")}</p>
        <div className={s.between}><span><b>{t("official")}</b> {officialBadge}</span></div>
        <p className={s.note}>{t("officialNote")}</p>
        {totals}
        <div className={s.pages}>
          {faces.map((f, i) => heard.has(i) && (
            <div key={i} className={s.row}>
              <b className={s.pageNo}>{fill(t("page"), { n: n(f.page) })}</b>
              <small>{HASAD_COUNTERS.map((k) => `${t(`s${k}`)} ${n(counts[i][k])}`).join(" · ")}</small>
              {badge(ratings[i])}
            </div>
          ))}
        </div>
        <p className={s.note} style={{ marginTop: 8 }}>{t("resultNote")}</p>
        <div className={s.decision}>
          <b>{t("decisionTitle")}</b> <span className={s.pill}>{t("required")}</span>
          <p className={s.note}>{fill(t("suggested"), { d: t(`d${suggested}`) })}</p>
          <div className={s.choices}>
            <button type="button" className={s.choice} aria-pressed={decision === "CONTINUE"} onClick={() => setDecision("CONTINUE")}><b>✓ {t("dCONTINUE")}</b><span>{t("dCONTINUEhint")}</span></button>
            <button type="button" className={`${s.choice} ${s.redo}`} aria-pressed={decision === "RESTART"} onClick={() => setDecision("RESTART")}><b>↺ {t("dRESTART")}</b><span>{t("dRESTARThint")}</span></button>
          </div>
          {decision === "CONTINUE" && official === "FAIL" && kind !== "DRAW" && <p className={s.note} style={{ marginTop: 8 }}>{t("failContinue")}</p>}
          {decision === "RESTART" && (
            <>
              <label className={s.inline} style={{ marginTop: 10 }}><span className={s.note}>{t("restartFrom")}</span>
                <select className={s.sel} value={from} onChange={(e) => setFrom(e.target.value as RestartFrom)}>
                  {restartOptions.map((o) => <option key={o} value={o} disabled={o === "WORST_HIZB" && errors.length === 0}>{t(`from${o}`)}</option>)}
                </select>
              </label>
              <p className={s.note} style={{ marginTop: 6 }}>{t("restartNote")}</p>
            </>
          )}
          {kind === "STAGE" && <p className={s.note} style={{ marginTop: 6 }}>{t("stageDecisionNote")}</p>}
        </div>
        {error && <p className={c.error} role="alert" style={{ margin: "12px 0 0" }}>{error}</p>}
        <div className={s.between}>
          <button type="button" className={c.btn} disabled={busy} onClick={() => setDone(false)}>{t("edit")}</button>
          <button type="button" className={`${c.btn} ${s.go}`} disabled={busy || !decision} onClick={() => void save()}>{t("confirm")}</button>
        </div>
      </section>
    );
  }

  return (
    <div className={s.sess}>
      <section className={s.card}>
        <div className={s.top}>
          <div><h2>{fill(t("session"), { name })}</h2><p className={s.note}>{scope}</p></div>
          <button type="button" className={c.btn} onClick={() => (errors.length + hes.length || heard.size > 1 ? setLeaving(true) : onClose())}>{t("back")}</button>
        </div>
        {groups.length > 1 && (
          <label className={s.inline} style={{ marginBottom: 10 }}><span className={s.note}>{t("hizb")}</span>
            <select className={s.sel} value={face.group} onChange={(e) => go(faces.findIndex((f) => f.group === Number(e.target.value)))}>
              {groups.map((g) => <option key={g} value={g}>{faces.find((f) => f.group === g)!.label}</option>)}
            </select>
          </label>
        )}
        <div className={s.faces}>
          {faces.map((f, i) => {
            if (f.group !== face.group) return null;
            const k = HASAD_COUNTERS.reduce((sum, x) => sum + counts[i][x], 0);
            return <button key={i} type="button" className={s.face} aria-current={i === cur} onClick={() => go(i)}>{fill(t("page"), { n: n(f.page) })}<small>{k ? fill(t("notes"), { n: n(k) }) : heard.has(i) ? "✓" : "—"}</small></button>;
          })}
        </div>
        <div className={s.between}><b>{fill(t("faceOf"), { a: n(cur + 1), b: n(faces.length), p: n(face.page) })}</b>{badge(ratings[cur])}</div>
        <div className={s.counters}>
          {HASAD_COUNTERS.map((k) => (
            <div key={k} className={s.counter} data-testid={`counter-${k}`}>
              <b>{t(`c${k}`)}</b><output>{n(counts[cur][k])}</output>
              <div>
                <button type="button" aria-label={`${t("less")} — ${t(`c${k}`)}`} disabled={!counts[cur][k]} onClick={() => remove(k)}>−</button>
                <button type="button" className={s.plus} aria-label={`${t("more")} — ${t(`c${k}`)}`} aria-expanded={k === "HESITATION" ? undefined : picking === k} onClick={() => add(k)}>+</button>
              </div>
            </div>
          ))}
        </div>
        <MushafButton page={face.page} studentId={studentId} day={makkahDayDate(new Date())} marking={{ marks, onTap: mark }}
          onPage={(p) => { const i = faceAt(p); if (i >= 0) go(i); }} />
        <Face key={face.page} page={face.page} picking={picking} onPick={pick} onCancel={() => setPicking(null)} marked={errors.filter((e) => e.pageNo === face.page)} />
        <div className={s.between}>
          <button type="button" className={c.btn} disabled={cur === 0} onClick={() => go(cur - 1)}>{t("prevFace")}</button>
          {cur < faces.length - 1
            ? <button type="button" className={`${c.btn} ${s.go}`} onClick={() => go(cur + 1)}>{t("nextFace")}</button>
            : <button type="button" className={`${c.btn} ${s.go}`} disabled={!canFinish} onClick={finish}>{t("finish")}</button>}
        </div>
      </section>
      <section className={s.card}>
        <div className={s.top}><h2>{t("liveTitle")}</h2>{badge(worst)}</div>
        <p className={s.note}>{t("lowest")}</p>
        <div className={s.between}><b>{t("official")}</b>{officialBadge}</div>
        <p className={s.note}>{t("officialNote")}</p>
        {totals}
        <p className={s.note} style={{ marginTop: 10 }}>{fill(t("progress"), { a: n(heard.size), b: n(faces.length) })}</p>
        <button type="button" className={c.btn} style={{ width: "100%", margin: "10px 0 6px", whiteSpace: "normal" }} disabled={!canFinish} onClick={finish}>{t("early")}</button>
        {!canFinish && <p className={s.note}>{t("earlyNote")}</p>}
      </section>
      <Modal open={leaving} onClose={() => setLeaving(false)} title={t("back")} footer={<>
        <button type="button" className={c.btnDanger} onClick={onClose}>{t("back")}</button>
        <button type="button" className={c.btn} onClick={() => setLeaving(false)}>{t("cancel")}</button>
      </>}>{t("leaveAsk")}</Modal>
    </div>
  );
}

/** صورة الوجه مع تظليل آيات الخطأ، وقائمة آياته حين يُرصد خطأ (الخطأ يُسجَّل عند آيةٍ بعينها). */
function Face({ page, picking, marked, onPick, onCancel }: {
  page: number; picking: ErrorType | null; marked: { surah: number; ayah: number }[]; onPick: (a: { surah: number; ayah: number }) => void; onCancel: () => void;
}) {
  const { surahName } = useFormat();
  const t = useT("hasad");
  const locale = useLocale();
  const [face, setFace] = useState<FaceView | null>(null);
  const [failed, setFailed] = useState(false);
  const [noImage, setNoImage] = useState(false);
  const [polygons, setPolygons] = useState<Polygon[]>([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void (async () => {
      const res = await apiFetch(`/api/mushaf/faces/${page}`).catch(() => null);
      if (!live) return;
      if (!res?.ok) { setFailed(true); return; }
      const f = (await res.json()) as FaceView;
      if (!live) return;
      setFace(f);
      const list = await fetch(f.polygonsUrl).then((r) => r.json() as Promise<Polygon[]>).catch(() => []);
      if (live) setPolygons(list);
    })();
    return () => { live = false; };
  }, [page, attempt]);

  const surahs = [...new Set(face?.ayahs.map((a) => a.surah) ?? [])];
  const vb = face?.polygonViewBox;
  return (
    <>
      {picking && (
        <div className={s.ayahs} role="group" aria-label={t("pickAyah")}>
          <div className={s.top} style={{ margin: 0 }}><b>{t(`c${picking}`)} — {t("pickAyah")}</b><button type="button" className={c.btn} onClick={onCancel}>{t("cancel")}</button></div>
          {!face && <p className={s.note}>{t(failed ? "faceFailed" : "faceLoading")}</p>}
          <div>
            {surahs.map((x) => [
              <h3 key={x}>{surahName(x)}</h3>,
              ...face!.ayahs.filter((a) => a.surah === x).map((a) => <button key={`${x}:${a.ayah}`} type="button" className={s.num} onClick={() => onPick(a)}>{num(a.ayah, locale)}</button>),
            ])}
          </div>
        </div>
      )}
      <div className={s.mushaf}>
        {failed ? <p>{t("faceFailed")} <button type="button" className={c.btn} onClick={() => setAttempt(attempt + 1)}>{t("retry")}</button></p>
          : !face ? <p>{t("faceLoading")}</p>
          : noImage ? <p>{t("faceFailed")}</p>
          : <img src={face.imageUrl} alt={t("faceAlt")} onError={() => setNoImage(true)} />}
        {face && vb && !noImage && (
          <svg viewBox={`0 0 ${vb.width} ${vb.height}`} preserveAspectRatio="none" aria-hidden>
            {polygons.filter((p) => marked.some((m) => m.surah === p.surahNumber && m.ayah === p.ayahNumber)).map((p, i) => (
              <path key={i} d={p.polygon} fill="var(--color-error-fill)" stroke="var(--color-error-stroke)" strokeWidth={0.6} />
            ))}
          </svg>
        )}
      </div>
    </>
  );
}
