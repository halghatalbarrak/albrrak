"use client";

import { useMemo } from "react";
import { fill, num } from "@/lib/ui-format";
import { counted } from "./plural";
import { useLocale, useT } from "./useT";

/** عبارات المُدَّكِر المركّبة باللغة المعروضة: المعدود والمراحل والأوجه. */
export function useMuddakirText() {
  const t = useT("muddakir");
  const locale = useLocale();
  return useMemo(() => {
    const n = (x: number) => num(x, locale);
    return {
      stageLabel: (stage: number) => `${t("stage")} ${n(stage)}`,
      supervisorLoadLabel: (load: number, max: number) => `${n(load)} ${t("loadWord")} ${n(max)}`,
      faceCount: (x: number) => counted(x, "face", locale),
      timesCount: (x: number) => counted(x, "time", locale),
      stepsCount: (x: number) => counted(x, "step", locale),
      positionMoved: (name: string, page: number) => fill(t("positionMoved"), { name, page: n(page) }),
      faceSpan: (from: number, to: number) => (from === to ? `${t("face")} ${n(from)}` : fill(t("faceSpan"), { from: n(from), to: n(to) })),
      juzLabel: (x: number) => fill(t("juzLabel"), { n: n(x) }),
    };
  }, [t, locale]);
}
