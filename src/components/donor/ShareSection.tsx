"use client";

import { useEffect, useRef, useState } from "react";

import { REPORT_H, REPORT_W, reportPng } from "@/lib/report-draw";
import { shareImages } from "@/lib/share-images";
import { useT } from "@/i18n/useT";
import s from "./paper.module.css";

export type Draw = (canvas: HTMLCanvasElement, live: () => boolean) => Promise<string | null>;

/** عنوان القسم وزرّ مشاركته. تُجهَّز صورته قبل الضغط، فالآيفون لا يقبل المشاركة بعد انتظار. */
export function ShareSection({ title, sub, file, draw }: { title: string; sub: string; file: string; draw: Draw }) {
  const t = useT("impact");
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState<File | null>(null);
  const [said, setSaid] = useState("");
  const [note, setNote] = useState(false);
  useEffect(() => {
    let live = true;
    setReady(null); setNote(false);
    void draw(canvas.current!, () => live).then(async (text) => {
      if (!live || text === null) return;
      const blob = await reportPng(canvas.current!);
      if (live) { setSaid(text); setReady(new File([blob], file, { type: "image/png" })); }
    }).catch(() => undefined); // بلا صورةٍ يبقى الزرّ معطّلاً، والأرقام ظاهرة
    return () => { live = false; };
  }, [draw, file]);
  return (
    <>
      <div className={s.title}>
        <div><h3>{title}</h3><p>{sub}</p></div>
        <button type="button" className={s.share} disabled={!ready} aria-label={`${t("share")} · ${title}`} onClick={() => void shareImages([ready!]).then((ok) => setNote(!ok))}>
          <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.6" y1="13.5" x2="15.4" y2="17.5" /><line x1="15.4" y1="6.5" x2="8.6" y2="10.5" /></svg>
        </button>
      </div>
      {note && <p role="status" style={{ margin: 0 }}>{t("shareOff")}</p>}
      <canvas ref={canvas} width={REPORT_W} height={REPORT_H} className={s.canvas} aria-hidden="true" data-report-logos="" data-testid="share-canvas" data-ready={!!ready} data-text={said} />
    </>
  );
}
