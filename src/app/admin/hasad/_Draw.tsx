"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DrawState } from "@/server/hasad-draw";
import { Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fill, num } from "@/lib/ui-format";
import s from "./hasad.module.css";

const TURN_MS = 4300;
// ألوان القطاعات وحبرها من المحاكاة، ثابتةٌ في الوضعين.
const SEG = [["#C29A6F", "#2B1F16"], ["#3B2A1E", "#F2E8D8"], ["#2F6B4F", "#fff"], ["#E6D3B3", "#3B312A"], ["#8A6538", "#fff"], ["#6E8F78", "#1E1510"]];

/** القرعة: الخادم يختار، والعجلة تدور لتقف على من اختاره. */
export function Draw({ circles, isManager, busy, onStart }: {
  circles: { id: string; name: string }[]; isManager: boolean; busy: boolean; onStart: (lotId: string, name: string, circle: string) => void;
}) {
  const t = useT("hasad");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [circleId, setCircleId] = useState(circles[0]?.id ?? "");
  const [data, setData] = useState<DrawState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [asking, setAsking] = useState(false);
  const active = useRef(circleId);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async (id: string) => {
    const res = await apiFetch(`/api/hasad/draw?circleId=${id}`).catch(() => null);
    if (active.current !== id) return; // انتقل إلى حلقةٍ أخرى أثناء الجلب
    if (!res?.ok) { setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("loadFailed")); return; }
    setData((await res.json()) as DrawState);
  }, [t]);
  useEffect(() => {
    active.current = circleId;
    setData(null); setError(null); setTurn(0); setSpinning(false);
    if (circleId) void load(circleId);
    return () => clearTimeout(timer.current);
  }, [circleId, load]);

  const send = async (url: string, method: string, body?: object): Promise<Record<string, string> | null> => {
    setError(null);
    const res = await apiFetch(url, { method, body }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as Record<string, string> | null | undefined;
    if (res?.ok) return j ?? {};
    setError(j?.error ?? t("failed"));
    return null;
  };

  if (circles.length === 0) return <p className={c.empty}>{t("noCircles")}</p>;
  const left = data?.students.filter((x) => !x.drawn) ?? [];
  const drawn = (data?.students.length ?? 0) - left.length;

  const spin = async () => {
    const id = circleId;
    setSpinning(true);
    const lot = await send("/api/hasad/draw", "POST", { circleId: id });
    if (active.current !== id) return;
    const i = left.findIndex((x) => x.id === lot?.studentId);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (lot && i >= 0 && !still) setTurn(360 * 6 + 360 - (i + 0.5) * (360 / left.length));
    timer.current = setTimeout(() => {
      void load(id).then(() => { if (active.current === id) { setTurn(0); setSpinning(false); } });
    }, lot && i >= 0 && !still ? TURN_MS : 0);
  };
  const again = async (url: string, method: string, body?: object) => { if (await send(url, method, body)) await load(circleId); };

  const cur = spinning ? null : data?.current;
  return (
    <div className={s.draw}>
      <section className={s.card}>
        <div className={s.top}>
          <h2>{t("drawTitle")}</h2>
          <select className={s.sel} aria-label={t("circle")} value={circleId} disabled={spinning} onChange={(e) => setCircleId(e.target.value)}>
            {circles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        {error && <p className={c.error} role="alert">{error}</p>}
        {!data && !error && <Skeleton height={320} />}
        {data && (
          <div className={s.stage}>
            {data.students.length === 0 ? <p className={c.empty}>{t("noPool")}</p> : (
              <>
                <div className={s.wheelBox}>
                  <div className={s.pointer} />
                  <Wheel names={left.map((x) => x.name)} turn={turn} />
                  <div className={s.hub}>{n(left.length)}</div>
                </div>
                <button type="button" className={s.spin} disabled={spinning} onClick={() => void spin()}>{t(spinning ? "spinning" : "spin")}</button>
              </>
            )}
            <div className={`${s.win} ${cur ? s.got : ""}`} aria-live="polite">
              {!cur && <span className={s.note}>{t("wheelHint")}</span>}
              {cur && (
                <>
                  <div><span className={s.note}>{t("winner")}</span><b data-testid="winner">{cur.name}</b></div>
                  {cur.result ? <span className={`${s.pill} ${cur.result.rank === "FAIL" ? s.bad : s.good}`}>{t(`g${cur.result.rank}`)} · {t(`d${cur.result.decision}`)}</span> : (
                    <>
                      {cur.canStart
                        ? <button type="button" className={`${c.btn} ${s.go}`} disabled={busy} onClick={() => onStart(cur.lotId, cur.name, circles.find((x) => x.id === circleId)?.name ?? "")}>{t("startDraw")}</button>
                        : <span className={s.pill}>{t("neutralOnly")}</span>}
                      <button type="button" className={c.btn} disabled={busy} onClick={() => void again(`/api/hasad/draw/${cur.lotId}`, "DELETE")}>{t("absent")}</button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>
      {data && data.students.length > 0 && (
        <section className={s.card}>
          <div className={s.top}><h2>{fill(t("round"), { n: n(data.cycle) })}</h2><span className={s.note}>{fill(t("drawnOf"), { a: n(drawn), b: n(data.students.length) })}</span></div>
          <div className={s.bar}><i style={{ width: `${(drawn / data.students.length) * 100}%` }} /></div>
          <p className={s.note}>{t("roundNote")}</p>
          <ul className={s.names}>{data.students.map((x) => <li key={x.id} className={x.drawn ? s.drawn : undefined}>{x.name}</li>)}</ul>
          {isManager && <button type="button" className={c.btn} style={{ width: "100%", marginTop: 12 }} disabled={spinning || drawn === 0} onClick={() => setAsking(true)}>{t("newRound")}</button>}
        </section>
      )}
      <Modal open={asking} onClose={() => setAsking(false)} title={t("newRound")} footer={<>
        <button type="button" className={c.btnPrimary} onClick={() => { setAsking(false); void again("/api/hasad/draw", "PUT", { circleId }); }}>{t("newRound")}</button>
        <button type="button" className={c.btn} onClick={() => setAsking(false)}>{t("cancel")}</button>
      </>}>{t("newRoundAsk")}</Modal>
    </div>
  );
}

function Wheel({ names, turn }: { names: string[]; turn: number }) {
  const seg = 360 / names.length;
  const at = (deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(100 + 100 * Math.cos(a)).toFixed(3)},${(100 + 100 * Math.sin(a)).toFixed(3)}`; };
  const size = names.length > 10 ? 8.5 : names.length > 7 ? 9.5 : 10.5;
  return (
    <svg className={`${s.wheel} ${turn ? s.turning : ""}`} viewBox="0 0 200 200" style={{ transform: `rotate(${turn}deg)` }} data-testid="wheel" aria-hidden>
      {names.map((name, i) => {
        // آخر قطاعٍ يجاور الأوّل، فلا يأخذ لونه.
        const [bg, ink] = SEG[names.length > 1 && names.length % SEG.length === 1 && i === names.length - 1 ? 2 : i % SEG.length];
        const mid = (i + 0.5) * seg - 90;
        return (
          <g key={i}>
            {names.length === 1 ? <circle cx="100" cy="100" r="100" fill={bg} />
              : <path d={`M100,100 L${at(i * seg)} A100,100 0 ${seg > 180 ? 1 : 0},1 ${at((i + 1) * seg)} Z`} fill={bg} stroke="#FBF8F2" strokeWidth="1.5" />}
            <text transform={`rotate(${mid} 100 100) translate(160 100)${mid > 90 && mid < 270 ? " rotate(180)" : ""}`} textAnchor="middle" dominantBaseline="middle" fontSize={size} fontWeight="700" fill={ink}>{name.trim().split(/\s+/)[0]}</text>
          </g>
        );
      })}
    </svg>
  );
}
