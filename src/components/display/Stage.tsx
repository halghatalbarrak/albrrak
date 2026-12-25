"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { apiFetch } from "@/lib/api-fetch";
import { DisplayTv } from "./DisplayTv";
import s from "./stage.module.css";

const W = 1280, H = 720; // يُرسم بمقاس التلفاز ثمّ يُصغَّر كلّه، فلا يختلف خطٌّ ولا سطر

/** عرض الحاوية ⟵ نسبة التصغير. */
export function useScale() {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = ref.current!;
    const fit = () => setScale(Math.min(el.clientWidth / W, el.clientHeight / H));
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return { ref, scale };
}
export const box = (scale: number): CSSProperties => ({ width: W, height: H, transform: `translate(-50%,-50%) scale(${scale})` });
export const STAGE = { width: W, height: H };

/** البثّ المباشر: ما على التلفاز الآن نفسه، والضغط يملأ به الشاشة (وفي الجوال القائم يُدار عرضاً). */
export function LiveStage({ load, label, close }: { load: () => Promise<Response>; label: string; close: string }) {
  const { ref, scale } = useScale();
  const [full, setFull] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => { setFull(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }, []);
  const toggle = () => {
    if (full) { shut(); return; }
    setFull(true);
    void wrap.current?.requestFullscreen?.().catch(() => {}); // آيفون لا يسمح به: تكفي الطبقة فوق الصفحة
  };
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") shut(); };
    const left = () => { if (!document.fullscreenElement) setFull(false); };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", left);
    return () => { document.body.style.overflow = ""; window.removeEventListener("keydown", key); document.removeEventListener("fullscreenchange", left); };
  }, [full, shut]);
  return (
    <div className={s.frame}>
      <div ref={wrap} className={full ? s.full : s.fit} data-testid="live" data-full={full || undefined}>
        <div ref={ref} className={full ? s.turn : s.fit}>
          <div className={s.scaled} style={box(scale)}><DisplayTv load={load} stage={STAGE} /></div>
        </div>
        <button type="button" className={s.hit} aria-label={full ? close : label} aria-expanded={full} onClick={toggle}>{full && <span className={s.x} aria-hidden>✕</span>}</button>
      </div>
    </div>
  );
}

/** صورةٌ مصغّرة لإحدى الشاشات الأربع، من محتواها نفسه. */
export function Thumb({ what }: { what: string }) {
  const { ref, scale } = useScale();
  const load = useCallback(() => apiFetch(`/api/admin/display/preview?what=${what}`), [what]);
  return <div ref={ref} className={s.thumb} aria-hidden data-testid="thumb"><div className={s.scaled} style={box(scale)}><DisplayTv load={load} live={false} still stage={STAGE} /></div></div>;
}
