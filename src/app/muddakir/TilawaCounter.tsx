"use client";

// §١٣ — ودجة مُعين التسميع Tilawa داخل شاشة الحافظ اليوميّة (PR2).
// تتلقّى مقطعاً وتعرض زرّ «▶ ابدأ التسميع»؛ عند الانتهاء:
//   • لا أخطاء  → يقترح +١  → إن أكّد الحافظ: onCleanPass()
//   • خطأ مؤكَّد → يقترح «أخطأت» → إن أكّد الحافظ: onError()
// الأزرار اليدويّة (أخطأت / تراجع / +١) تبقى دائماً في المكوّن الأب.

import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";
import type { Tilawa, TilawaSession, Microphone } from "@tilawa/core";

type TierName = "full" | "lite";
type WidgetState = "idle" | "loading" | "recording" | "proposal-clean" | "proposal-error";

interface Passage {
  fromSurah: number; fromAyah: number; toSurah: number; toAyah: number;
}

interface Props {
  passage: Passage;
  modelSize: TierName;
  onCleanPass: () => void;
  onError: () => void;
}

export function TilawaCounter({ passage, modelSize, onCleanPass, onError }: Props) {
  const t = useT("muddakir");
  const [widgetState, setWidgetState] = useState<WidgetState>("idle");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const tilawaRef = useRef<Tilawa | null>(null);
  const sessionRef = useRef<TilawaSession | null>(null);
  const micRef = useRef<Microphone | null>(null);

  // شاشة التكرار تُغلق أثناء التسميع: لا يبقى الميكروفون مفتوحاً بعدها.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; void micRef.current?.stop().catch(() => {}); micRef.current = null; };
  }, []);

  const start = useCallback(async () => {
    setWidgetState("loading");
    setErrMsg(null);
    try {
      const { createTilawa } = await import("@tilawa/core/web");
      if (!tilawaRef.current) {
        tilawaRef.current = await createTilawa({ tier: modelSize });
      }
      const tilawa = tilawaRef.current;
      const isSingleSurah = passage.fromSurah === passage.toSurah;
      const session = isSingleSurah
        ? tilawa.startMemorization({ surah: passage.fromSurah, fromAyah: passage.fromAyah, toAyah: passage.toAyah })
        : tilawa.startFreeRecitation();
      sessionRef.current = session;
      const mic = await tilawa.listen(session);
      if (!alive.current) { await mic.stop(); return; }
      micRef.current = mic;
      setWidgetState("recording");
    } catch {
      setErrMsg(t("tilawaStartError"));
      setWidgetState("idle");
    }
  }, [passage.fromSurah, passage.toSurah, passage.fromAyah, passage.toAyah, modelSize, t]);

  const stop = useCallback(async () => {
    if (!micRef.current || !sessionRef.current) return;
    try {
      await micRef.current.stop();
      const hasMistakes = sessionRef.current.mistakes().length > 0;
      setWidgetState(hasMistakes ? "proposal-error" : "proposal-clean");
    } catch {
      setWidgetState("idle");
    }
    micRef.current = null;
  }, []);

  const confirmClean = useCallback(() => { setWidgetState("idle"); onCleanPass(); }, [onCleanPass]);
  const confirmError = useCallback(() => { setWidgetState("idle"); onError(); }, [onError]);
  const dismiss = useCallback(() => { setWidgetState("idle"); }, []);

  if (widgetState === "loading") {
    return <p style={{ fontSize: ui.text.xs, color: ui.color.muted, marginTop: sp(2) }}>{t("tilawaLoading")}</p>;
  }

  if (widgetState === "recording") {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: sp(2), marginTop: sp(2) }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: ui.color.danger, display: "inline-block" }} />
        <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("tilawaRecording")}</span>
        <Button size="sm" variant="ghost" onClick={() => void stop()}>{t("tilawaStopBtn")}</Button>
      </div>
    );
  }

  if (widgetState === "proposal-clean") {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: sp(2), flexWrap: "wrap", marginTop: sp(2), padding: sp(2), border: `1px solid ${ui.color.success}`, borderRadius: 8 }}>
        <span style={{ fontSize: ui.text.xs }}>{t("tilawaProposalClean")}</span>
        <Button size="sm" variant="primary" onClick={confirmClean}>{t("tilawaConfirm")}</Button>
        <Button size="sm" variant="ghost" onClick={dismiss}>{t("tilawaDiscard")}</Button>
      </div>
    );
  }

  if (widgetState === "proposal-error") {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: sp(2), flexWrap: "wrap", marginTop: sp(2), padding: sp(2), border: `1px solid ${ui.color.danger}`, borderRadius: 8 }}>
        <span style={{ fontSize: ui.text.xs }}>{t("tilawaProposalError")}</span>
        <Button size="sm" variant="danger" onClick={confirmError}>{t("tilawaConfirm")}</Button>
        <Button size="sm" variant="ghost" onClick={dismiss}>{t("tilawaDiscard")}</Button>
      </div>
    );
  }

  // idle
  return (
    <div style={{ marginTop: sp(2) }}>
      {errMsg && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, margin: `0 0 ${sp(1)}` }}>{errMsg}</p>}
      <Button size="sm" variant="ghost" onClick={() => void start()}>{t("tilawaStartBtn")}</Button>
    </div>
  );
}
