"use client";

import { useCallback } from "react";
import { useT } from "@/i18n/useT";

/** اسم خانة الصور (شهرٌ أو موسمٌ أو الافتراضيّة) بلغة القارئ. */
export function useSlotName(): (slot: string) => string {
  const t = useT("display");
  return useCallback((slot: string) => t(`slot${slot}`), [t]);
}
