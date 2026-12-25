"use client";

import { useState } from "react";

import { ui } from "@/components/ui";
import { Arrow } from "@/components/ui/Arrow";
import { useT } from "@/i18n/useT";
import { fill } from "@/lib/ui-format";
import { DisplayTv, type StepControl } from "./DisplayTv";
import { STAGE, box, useScale } from "./Stage";
import s from "./stage.module.css";

/** استعراض الشاشة كما ستظهر على التلفاز (16:9)، قراءةً فقط. يُرسم بمقاس التلفاز ويُصغَّر، فيظهر على الجوال كما هو. */
export function PreviewStage({ load, home, note }: { load: () => Promise<Response>; /** حين لا صفحةَ سابقة */ home: string; note: string }) {
  const t = useT("display");
  const { ref, scale } = useScale();
  const [step, setStep] = useState<StepControl | null>(null);
  const back = () => { if (window.history.length > 1) window.history.back(); else window.location.assign(home); };
  return (
    <div className={s.preview} style={{ fontFamily: ui.font }}>
      <div className={s.previewBar}>
        <button type="button" onClick={back} className={s.btn}><Arrow back /> {t("previewBack")}</button>
        <span style={{ fontSize: ui.text.xs }}>{note}</span>
      </div>
      <div ref={ref} className={s.previewFit}>
        <div className={s.scaled} style={box(scale)}>
          <DisplayTv load={load} live={false} stage={STAGE} onStep={setStep} />
        </div>
      </div>
      {step && step.total > 1 && (
        <nav className={s.previewBar} data-testid="preview-nav">
          <button type="button" className={s.btn} onClick={() => step.go(-1)}><Arrow back /> {t("previewPrev")}</button>
          <span aria-live="polite">{fill(t("previewAt"), { p0: step.at + 1, p1: step.total })}</span>
          <button type="button" className={s.btn} onClick={() => step.go(1)}>{t("previewNext")} <Arrow /></button>
        </nav>
      )}
    </div>
  );
}
