"use client";

import { useState } from "react";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fill, num } from "@/lib/ui-format";
import { rangeText, type Result } from "./_lib";
import { TaskCard } from "./_TaskCard";
import { QuickPick } from "./_QuickPick";
import type { Bound, Grade } from "./_types";
import c from "./unified.module.css";

const GRADES: Grade[] = ["EXCELLENT", "GOOD", "WEAK"];

/** بطاقة الترسيخ أو المراجعة: تمّ/لم يتمّ، و«+ زيادة»، وأخطاء الوحدات. */
export function ConsolidationRow({ title, hint, bounds, studentId, date, active, result, points, grade, onGrade, onDone, onExtra }: {
  title: string; hint: string; bounds: Bound[];
  studentId: string; date: string;
  active: boolean;
  result: Result;
  points: { yes?: number; no?: number; extra?: number };
  grade: Grade | null;
  onGrade: (g: Grade | null) => Promise<boolean>;
  onDone: (done: boolean) => void;
  onExtra: () => Promise<boolean>;
}) {
  const t = useT("unified");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Record<number, number>>(() => Object.fromEntries(bounds.map((b, i) => [i, Math.min(b.savedErrors ?? 0, 3)])));
  const [note, setNote] = useState<Record<number, "saved" | "reverted" | undefined>>({});
  const [extra, setExtra] = useState<"idle" | "busy" | "done">("idle");

  const errored = Object.values(errors).filter((e) => e > 0).length;

  const tap = async (i: number) => {
    const next = ((errors[i] ?? 0) + 1) % 4;
    setErrors((p) => ({ ...p, [i]: next }));
    if (!bounds[i].sessionId) return;
    const res = await apiFetch(`/api/students/${studentId}/unit-errors`, { method: "POST", body: { sessionId: bounds[i].sessionId, errorCount: next, date } });
    if (!res.ok) return;
    const j = (await res.json()) as { reverted?: boolean; undidRevert?: boolean };
    setNote((p) => ({ ...p, [i]: j.reverted && !j.undidRevert ? "reverted" : "saved" }));
  };

  const addExtra = async () => {
    setExtra("busy");
    setExtra((await onExtra()) ? "done" : "idle");
  };

  return (
    <TaskCard
      title={title} active={active} result={result} range={rangeText(bounds, locale)}
      hint={bounds.length > 1 ? `${hint} · ${fill(t("units"), { n: num(bounds.length, locale) })}` : hint}
      answers={{
        yes: t("done"), no: t("notDone"), yesPoints: points.yes, noPoints: points.no,
        yesId: "consol-btn-done", noId: "consol-btn-not-done", onSet: (v) => { if (v !== result) onDone(v); },
      }}
      actions={
        <button type="button" className={c.plus} data-testid="consol-btn-extra" disabled={!active || extra === "busy"} onClick={() => void addExtra()}>
          {t("addMore")}
        </button>
      }
    >
      {((active && result === true) || extra === "done" || bounds.length > 0) && (
        <>
          {active && result === true && (
            <QuickPick label={t("grade")} testId="grade-pick" value={grade} onPick={onGrade}
              options={GRADES.map((g) => ({ value: g, text: t(`grade${g}`) }))} />
          )}
          {extra === "done" && <div className={c.pos} role="status">{t("extraSaved")}</div>}
          {bounds.length > 0 && (
            <button type="button" className={c.chip} data-testid="consol-btn-errors" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {t(open ? "hideErrors" : "unitErrors")}{errored > 0 ? ` ${num(errored, locale)}` : ""}
            </button>
          )}
          {open && bounds.map((b, i) => (
            <div key={i} className={c.unit}>
              <bdi>{rangeText([b], locale)}</bdi>
              {note[i] && <span className={note[i] === "reverted" ? c.neg : c.pos}>{t(note[i] === "reverted" ? "unitReverted" : "saved")}</span>}
              <button type="button" className={errors[i] >= 2 ? c.err2 : errors[i] === 1 ? c.err1 : ""} onClick={() => void tap(i)}>{t(`unitErr${errors[i] ?? 0}`)}</button>
            </div>
          ))}
        </>
      )}
    </TaskCard>
  );
}
