"use client";

// §١٣ PR3 — مُحدِّد الخطأ للربط والمراجعة:
// يُتابع التلاوة الحرّة عبر @tilawa/core ويعرض كلّ خطأٍ مؤكَّد مع صفحته وسطره من MushafLine.
// بالنقر على «تسجيل» يفتح نافذة تسجيل الخطأ القائمة مملوءةً بالصفحة والسطر.
import { useCallback, useRef, useState } from "react";

import { Button, ui, sp } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useT } from "@/i18n/useT";
import { findLineForAyah } from "@/lib/muddakir/tilawa-line-lookup";
import type { TilawaLineMap } from "@/lib/muddakir/tilawa-line-lookup";
import type { Microphone, Tilawa, TilawaSession } from "@tilawa/core";
import type { CheckerEvent } from "@tilawa/core";

type TierName = "full" | "lite";
type LocatorState = "idle" | "loading" | "recording" | "ended";

interface LocatedError {
  id: string;
  page: number;
  lineNo: number;
}

interface Props {
  lineMap: TilawaLineMap;
  modelSize: TierName;
  onLocatedError: (page: number, lineNo: number) => void;
}

export function TilawaLocator({ lineMap, modelSize, onLocatedError }: Props) {
  const t = useT("muddakir");
  const [state, setState] = useState<LocatorState>("idle");
  const [errors, setErrors] = useState<LocatedError[]>([]);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const tilawaRef = useRef<Tilawa | null>(null);
  const sessionRef = useRef<TilawaSession | null>(null);
  const micRef = useRef<Microphone | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  const handleEvent = useCallback((event: { type: string }) => {
    if (event.type !== "checker") return;
    const ev = event as CheckerEvent;
    if (ev.state === "confirmed") {
      const pos = findLineForAyah(lineMap, ev.location.surah, ev.location.ayah);
      if (!pos) return;
      setErrors((prev) => prev.some((x) => x.id === ev.id) ? prev : [...prev, { id: ev.id, page: pos.page, lineNo: pos.lineNo }]);
    } else if (ev.state === "resolved" || ev.state === "uncertain") {
      setErrors((prev) => prev.filter((x) => x.id !== ev.id));
    }
  }, [lineMap]);

  const start = useCallback(async () => {
    setState("loading");
    setErrors([]);
    setErrMsg(null);
    try {
      const { createTilawa } = await import("@tilawa/core/web");
      if (!tilawaRef.current) tilawaRef.current = await createTilawa({ tier: modelSize });
      const session = tilawaRef.current.startFreeRecitation();
      sessionRef.current = session;
      unsubRef.current = session.subscribe(handleEvent);
      micRef.current = await tilawaRef.current.listen(session);
      setState("recording");
    } catch {
      setErrMsg(t("tilawaStartError"));
      setState("idle");
    }
  }, [modelSize, handleEvent, t]);

  const stop = useCallback(async () => {
    if (unsubRef.current) { unsubRef.current(); unsubRef.current = null; }
    if (micRef.current) { try { await micRef.current.stop(); } catch { /* ignore */ } micRef.current = null; }
    // استيعاب الأخطاء المؤكَّدة المتبقّية بعد الإيقاف
    if (sessionRef.current) {
      for (const ev of sessionRef.current.mistakes()) {
        const pos = findLineForAyah(lineMap, ev.location.surah, ev.location.ayah);
        if (!pos) continue;
        setErrors((prev) => prev.some((x) => x.id === ev.id) ? prev : [...prev, { id: ev.id, page: pos.page, lineNo: pos.lineNo }]);
      }
    }
    setState("ended");
  }, [lineMap]);

  const dismiss = useCallback((id: string) => {
    setErrors((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return (
    <div style={{ marginTop: sp(2), borderTop: `1px solid ${ui.color.soft}`, paddingTop: sp(2) }}>
      {/* أزرار التحكّم */}
      {state === "idle" || state === "ended" ? (
        <Button size="sm" variant="ghost" onClick={() => void start()}>{t("tilawaStartBtn")}</Button>
      ) : state === "loading" ? (
        <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("loading")}</span>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: sp(2) }}>
          <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("tilawaRecording")}</span>
          <Button size="sm" variant="ghost" onClick={() => void stop()}>{t("tilawaStopBtn")}</Button>
        </div>
      )}

      {/* رسالة الخطأ */}
      {errMsg && <p style={{ fontSize: ui.text.xs, color: ui.color.danger, marginTop: sp(1) }}>{errMsg}</p>}

      {/* قائمة الأخطاء المؤكَّدة */}
      {errors.length > 0 && (
        <div style={{ marginTop: sp(2), display: "flex", flexDirection: "column", gap: sp(1) }}>
          {errors.map((err) => (
            <div key={err.id} style={{ display: "flex", alignItems: "center", gap: sp(2), padding: sp(2), background: ui.color.soft, borderRadius: 6, flexWrap: "wrap" }}>
              <span style={{ fontSize: ui.text.xs, color: ui.color.danger }}>
                {t("tilawaLocatorErrorLabel")} — {t("pageWord")} {arNum(err.page)} {t("lineWord")} {arNum(err.lineNo)}
              </span>
              <Button size="sm" onClick={() => { onLocatedError(err.page, err.lineNo); dismiss(err.id); }}>
                {t("tilawaLocatorRecord")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => dismiss(err.id)}>{t("tilawaDiscard")}</Button>
            </div>
          ))}
        </div>
      )}

      {/* رسالة «لا أخطاء» بعد الإيقاف */}
      {state === "ended" && errors.length === 0 && (
        <p style={{ fontSize: ui.text.xs, color: ui.color.muted, marginTop: sp(1) }}>{t("tilawaLocatorNoErrors")}</p>
      )}
    </div>
  );
}
