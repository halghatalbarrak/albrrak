"use client";

import { useCallback } from "react";
import { useT } from "./useT";

/** اسم البرنامج من رمزه باللغة المعروضة. */
export function useProgramName(): (key: string) => string {
  const t = useT("gamification");
  return useCallback((key: string) => t(`program${key}`), [t]);
}
