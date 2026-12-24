"use client";

import { useEffect, useState } from "react";
import c from "./unified.module.css";

/** اختيارٌ اختياريّ بضغطةٍ واحدة: يُحفظ فوراً، والضغط على المختار يمسحه. ويعود إن رُفض. */
export function QuickPick<T extends string | number>({ label, options, value, onPick, testId }: {
  label: string; options: { value: T; text: string }[]; value: T | null;
  onPick: (v: T | null) => Promise<boolean>;
  testId: string;
}) {
  const [shown, setShown] = useState(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setShown(value); }, [value]);
  const pick = async (v: T) => {
    const next = shown === v ? null : v;
    setShown(next);
    setBusy(true);
    if (!(await onPick(next))) setShown(value);
    setBusy(false);
  };
  return (
    <div className={c.quick} role="group" aria-label={label} data-testid={testId}>
      <span className={c.hint}>{label}</span>
      {options.map((o) => (
        <button key={o.value} type="button" disabled={busy} aria-pressed={shown === o.value} className={shown === o.value ? c.quickOn : ""} onClick={() => void pick(o.value)}>{o.text}</button>
      ))}
    </div>
  );
}
