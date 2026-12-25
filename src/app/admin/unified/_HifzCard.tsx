"use client";

import { useState } from "react";
import { useLocale, useT } from "@/i18n/useT";
import { num } from "@/lib/ui-format";
import { ReciteMushaf } from "@/components/mushaf/ReciteMushaf";
import { rangeText, type Result } from "./_lib";
import { TaskCard } from "./_TaskCard";
import type { Bound, PointValues } from "./_types";
import c from "./unified.module.css";

export interface HifzSave extends Pick<Bound, "fromSurah" | "fromAyah" | "toSurah" | "toAyah"> { attempts: number; mastered: boolean }

/** بطاقة الحفظ: المقرّر ثابتٌ لا يُعدَّل، والمحاولات ثلاثٌ (الحكم ١). */
export function HifzCard({ studentId, date, bound, repeat, active, result, saving, error, values, onSave }: {
  studentId: string; date: string; bound: Bound; repeat: boolean; active: boolean; result: Result; saving: boolean; error: string | null;
  values: PointValues; onSave: (s: HifzSave) => void;
}) {
  const t = useT("unified");
  const locale = useLocale();
  const [attempts, setAttempts] = useState(1);
  const { fromSurah, fromAyah, toSurah, toAyah } = bound;
  return (
    <TaskCard
      title={t("hifz")} range={rangeText([bound], locale)} hint={t("hifzHint")} active={active} saving={saving} result={result}
      answers={{
        yes: t("mastered"), no: t("notMastered"), yesPoints: values.HIFZ_DONE, noPoints: values.HIFZ_MISSED,
        yesId: "hifz-btn-mastered", noId: "hifz-btn-not-mastered",
        onSet: (mastered) => onSave({ fromSurah, fromAyah, toSurah, toAyah, attempts, mastered }),
      }}
      actions={<ReciteMushaf studentId={studentId} date={date} source="HIFZ" units={[bound]} className={c.plus} />}
    >
      {repeat && <p className={c.notice}>{t("repeatNotice")}</p>}
      <div className={c.tries}>
        <span>{t("attempts")}</span>
        {[1, 2, 3].map((x) => (
          <button key={x} type="button" aria-pressed={attempts === x} disabled={!active} className={`${c.try} ${attempts === x ? c.tryOn : ""}`} onClick={() => setAttempts(x)}>{num(x, locale)}</button>
        ))}
        {saving && <span>{t("saving")}</span>}
      </div>
      {error && <p className={c.error}>{error}</p>}
    </TaskCard>
  );
}
