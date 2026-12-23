"use client";

import type { ReactNode } from "react";
import { useLocale } from "@/i18n/useT";
import { signed, type Result } from "./_lib";
import c from "./unified.module.css";

export interface TaskAnswers {
  yes: string; no: string;
  yesPoints?: number; noPoints?: number;
  yesId: string; noId: string;
  onSet: (done: boolean) => void;
}

/** بطاقة مهمّة: العنوان، ونطاقها بالذهبيّ، وزرّا النتيجة بنقاطهما، وما يتبعهما. */
export function TaskCard({ title, range, hint, active, saving, result, answers, actions, children }: {
  title: string; range?: string; hint?: ReactNode;
  /** المهمّة معطّلة حتّى يُختار «حاضر» أو «متأخّر». */
  active: boolean;
  saving?: boolean;
  result?: Result;
  answers?: TaskAnswers;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const locale = useLocale();
  const answer = (value: boolean, label: string, points: number | undefined, id: string, on: string) => (
    <button
      type="button" data-testid={id} data-saved={result === value ? "true" : undefined} aria-pressed={result === value}
      disabled={!active || saving} className={`${c.sb} ${result === value ? on : ""}`} onClick={() => answers!.onSet(value)}
    >
      {result === value ? `✓ ${label}` : label}
      {points !== undefined && <small>{signed(points, locale)}</small>}
    </button>
  );
  return (
    <div className={`${c.task} ${active ? "" : c.off}`}>
      <div>
        <b>{title}</b>
        {range && <div className={c.range}><bdi>{range}</bdi></div>}
        {hint && <span className={c.hint}>{hint}</span>}
      </div>
      {(answers || actions) && (
        <div className={c.tb}>
          {answers && answer(true, answers.yes, answers.yesPoints, answers.yesId, c.onOk)}
          {answers && answer(false, answers.no, answers.noPoints, answers.noId, c.onNo)}
          {actions}
        </div>
      )}
      {children && <div className={c.wide}>{children}</div>}
    </div>
  );
}
