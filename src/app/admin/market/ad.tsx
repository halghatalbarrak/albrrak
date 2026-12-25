"use client";

import { fruitPhoto } from "@/components/baydar/Fruit";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import s from "@/components/baydar/baydar.module.css";
import { call } from "@/components/baydar/client";
import { Modal } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { AD_H, AD_W, drawFruitAd } from "@/lib/fruit-ad";
import type { AdminMarketItem } from "@/server/market";

/** إعلان الثمرة صورةً للنشر: يُرسم أمام الإدارة، وتعدّل عبارته، ثمّ يُنزَّل. */
export function FruitAd({ item, text, onSaved, onClose }: { item: AdminMarketItem; text: string; onSaved: (text: string) => void; onClose: () => void }) {
  const t = useT("market");
  const canvas = useRef<HTMLCanvasElement>(null);
  const [phrase, setPhrase] = useState(text);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const photo = fruitPhoto(item);
  const missing = !photo ? "adNeedPhoto" : item.pricePoints < 1 ? "adNeedPoints" : null;

  useEffect(() => {
    if (missing || !photo) return;
    let live = true;
    void drawFruitAd(canvas.current!, { photo, name: item.nameAr, points: item.pricePoints, phrase }, () => live)
      .then(() => { if (live) setReady(true); }, () => { if (live) { setReady(false); setNote({ ok: false, text: t("adFailed") }); } });
    return () => { live = false; };
  }, [missing, photo, item, phrase, t]);

  const download = () => canvas.current!.toBlob((blob) => {
    if (!blob) { setNote({ ok: false, text: t("adFailed") }); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "baydar.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }, "image/png");
  const save = async () => {
    const r = await call<{ adText: string }>("/api/admin/market/settings", { method: "PUT", body: { adText: phrase } });
    if (r.data) { onSaved(r.data.adText); setPhrase(r.data.adText); }
    setNote({ ok: !!r.data, text: r.data ? t("adSavedText") : r.error ?? t("errSave") });
  };

  return (
    <Modal open onClose={onClose} title={t("adTitle")} footer={missing
      ? <Link className={`${m.btnPrimary} ${s.tap}`} href={`/admin/market/${item.id}/edit`}>{t(photo ? "setPoints" : "adUpload")}</Link>
      : <button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={!ready} onClick={download}>{t("adDownload")}</button>}>
      {missing ? <p role="alert" className={m.error}>{t(missing)}</p> : (
        <div className={m.form}>
          <canvas ref={canvas} width={AD_W} height={AD_H} className={s.ad} role="img" aria-label={t("adPreview")} data-testid="ad" data-ready={ready} />
          <label className={m.field}>{t("adPhrase")}<textarea rows={2} maxLength={120} value={phrase} onChange={(e) => setPhrase(e.target.value)} /></label>
          <div className={s.between}><span className={s.sub}>{t("adPhraseHint")}</span><button type="button" className={`${m.btn} ${s.tap}`} disabled={!phrase.trim() || phrase === text} onClick={() => void save()}>{t("adSaveText")}</button></div>
          {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? m.note : m.error}>{note.text}</p>}
        </div>
      )}
    </Modal>
  );
}
