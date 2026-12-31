"use client";

import Link from "next/link";
import { useRef, useState, type PointerEvent } from "react";

import type { MyPledge } from "@/server/muddakir-pledge";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { pledgeText } from "@/lib/pledge-text";
import { signOut } from "@/lib/sign-out";
import { inkOf, isSignature, PAD, strokePath, type Stroke } from "@/lib/signature";
import { bothCalendars, fill } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import s from "./pledge.module.css";

const API = "/api/muddakir/pledge";

/** التوقيع مرسوماً من خطوطه. */
export const SignatureView = ({ strokes, label }: { strokes: readonly Stroke[]; label: string }) => (
  <svg viewBox={`0 0 ${PAD.w} ${PAD.h}`} role="img" aria-label={label}>{strokes.map((x, i) => <path key={i} className={s.ink} d={strokePath(x)} />)}</svg>
);

/** مساحةٌ بيضاء يُوقَّع فيها بالإصبع أو الفأرة. */
function SignaturePad({ strokes, onChange }: { strokes: Stroke[]; onChange: (next: Stroke[]) => void }) {
  const t = useT("pledge");
  const drawing = useRef<Stroke | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const at = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    const on = (v: number, size: number, max: number) => Math.min(max, Math.max(0, Math.round((v / size) * max)));
    return [on(e.clientX - box.left, box.width, PAD.w), on(e.clientY - box.top, box.height, PAD.h)];
  };
  const down = (e: PointerEvent<SVGSVGElement>) => { if (drawing.current) return; e.currentTarget.setPointerCapture(e.pointerId); drawing.current = at(e); setLive(drawing.current); };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = drawing.current;
    if (!d) return;
    const [x, y] = at(e);
    if (Math.hypot(x - d.at(-2)!, y - d.at(-1)!) < 6) return;
    drawing.current = [...d, x, y]; setLive(drawing.current);
  };
  const up = () => { const d = drawing.current; drawing.current = null; setLive(null); if (d) onChange([...strokes, d]); };
  const all = live ? [...strokes, live] : strokes;
  return (
    <div className={s.pad}>
      <svg viewBox={`0 0 ${PAD.w} ${PAD.h}`} preserveAspectRatio="none" role="img" aria-label={t("signHere")} data-testid="signature-pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {all.map((x, i) => <path key={i} className={s.ink} d={strokePath(x)} />)}
      </svg>
      {all.length === 0 && <span className={s.hint} aria-hidden="true">{t("signHere")}</span>}
    </div>
  );
}

/** شاشة التعهّد: تغطّي أيّ صفحةٍ يفتحها الحافظ حتّى يوقّع. والخادم يمنع يومه أيضاً. */
export function PledgeGate() {
  const t = useT("pledge"), td = useDataText();
  const locale = useLocale();
  const { data } = useLoad<MyPledge>(API);
  const [agreed, setAgreed] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const due = data?.pending;
  if (!due) return null;

  const sign = async () => {
    setBusy(true); setError(null);
    const res = await apiFetch(API, { method: "POST", body: { ref: due.ref, strokes, locale } }).catch(() => null);
    if (res?.ok) { window.location.reload(); return; }
    setBusy(false);
    setError(((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("failed"));
  };
  return (
    <div className={s.gate} role="dialog" aria-modal="true" aria-label={t("title")} data-testid="pledge-gate">
      <div className={s.sheet}>
        <h1>{t("title")}</h1>
        <p>{t("intro")}</p>
        <p className={s.text}>{pledgeText(due.kind, td(due.name), locale)}</p>
        <label className={s.agree}><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />{t("agree")}</label>
        <SignaturePad strokes={strokes} onChange={setStrokes} />
        <button type="button" className={c.btn} disabled={busy || inkOf(strokes) === 0} onClick={() => setStrokes([])}>{t("clear")}</button>
        {error && <p role="alert" className={c.error}>{error}</p>}
        <button type="button" className={c.btnPrimary} disabled={busy || !agreed || !isSignature(strokes)} onClick={() => void sign()}>{t(busy ? "saving" : "save")}</button>
        <button type="button" className={c.btn} onClick={() => void signOut()}>{t("signOut")}</button>
      </div>
    </div>
  );
}

/** عند الحافظ: انتظار موافقة الإدارة، وتعهّداته الموقَّعة. */
export function MyPledges({ stopped = false, onRefresh }: { stopped?: boolean; onRefresh?: () => void }) {
  const t = useT("pledge");
  const locale = useLocale();
  const { data } = useLoad<MyPledge>(API);
  if (!stopped && !data?.signed?.length) return null;
  return (
    <section className={c.card} data-testid="my-pledges" style={{ marginBlock: 12 }}>
      {stopped && <>
        <h2>{t("stopped")}</h2>
        {data?.waiting && <p role="status">{t("waiting")}</p>}
        <button type="button" className={c.btn} onClick={onRefresh}>{t("refresh")}</button>
      </>}
      {!!data?.signed?.length && <details>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer" }}>{t("mine")}</summary>
        {data.signed.map((p) => <p key={p.id} style={{ lineHeight: 1.8 }}><Link className={c.link} href={`/muddakir/pledge/${p.id}`}>{t(`kind_${p.kind}`)}</Link><br /><span className={c.sub}>{fill(t("signedOn"), { date: bothCalendars(makkahDayDate(new Date(p.signedAt)), locale) })}</span></p>)}
      </details>}
    </section>
  );
}
