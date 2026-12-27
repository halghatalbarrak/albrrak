"use client";

import { levelNote, MASTERY_LEVELS } from "@/i18n/mastery";
import { useLocale, useT } from "@/i18n/useT";
import type { MasteryLimits } from "@/lib/points";
import s from "./mastery-notes.module.css";

/** معنى «مميز» و«ناجح» و«غير متقن» بأخطاء الجزء. */
export function MasteryNotes({ limits }: { limits: MasteryLimits }) {
  const t = useT("reports"), locale = useLocale();
  return (
    <ul className={s.notes} data-testid="mastery-notes">
      {MASTERY_LEVELS.map((k) => <li key={k} className={s[k]}><b>{t(k)}:</b> {levelNote(k, limits, t, locale)}</li>)}
    </ul>
  );
}
