"use client";

import { useLocale, useT } from "@/i18n/useT";
import { fill, num, percent } from "@/lib/ui-format";
import { TaskCard } from "./_TaskCard";
import type { PointValues, Qaidah } from "./_types";
import c from "./unified.module.css";

/** القاعدة المدنية: الدرس والتطبيق والمراجعة. تقييمٌ واحدٌ لليوم يشمل الثلاثة (كما يسجّله المحرّك). */
export function QaidahPanel({ q, active, values, onEval, onDefer }: {
  q: Qaidah; active: boolean; values: PointValues;
  onEval: (mastered: boolean) => void; onDefer: () => void;
}) {
  const t = useT("unified");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);

  if (q.graduated || q.locked) return <p className={c.notice}>{t(q.locked ? "qGraduatedLocked" : "qGraduated")}</p>;

  const idx = q.lessonIndexInChapter ?? 0;
  const lesson = q.lessonName ?? "—";
  const hint = [
    q.chapterName,
    idx && q.lessonsInChapter ? fill(t("qLessonNo"), { n: n(idx), t: n(q.lessonsInChapter) }) : null,
    percent(q.percent, locale),
    q.consecutiveDeferrals > 0 ? fill(t("qDeferrals"), { n: n(q.consecutiveDeferrals) }) : null,
  ].filter(Boolean).join(" · ");

  return (
    <>
      <TaskCard
        title={t("qLesson")} range={lesson} hint={hint} active={active}
        result={q.todayResult === "MASTERED" ? true : q.todayResult === "NOT_MASTERED" ? false : null}
        answers={{
          yes: t("mastered"), no: t("notMastered"), yesId: "qaidah-btn-mastered", noId: "qaidah-btn-not-mastered",
          yesPoints: values.QAIDAH_LESSON_MASTERED, noPoints: values.QAIDAH_LESSON_NOT_MASTERED, onSet: onEval,
        }}
        actions={
          <button type="button" className={c.plus} disabled={!active} title={t("qDeferHint")} onClick={onDefer}>
            {q.todayResult === "DEFERRED" ? "✓ " : ""}{t("defer")}
          </button>
        }
      />
      <TaskCard title={t("qPractice")} range={lesson} hint={t("qWithLesson")} active={active} />
      {idx > 1 && (
        <TaskCard
          title={t("qReview")} active={active} hint={t("qWithLesson")}
          range={idx === 2 ? fill(t("qReviewOne"), { n: n(1) }) : fill(t("qReviewRange"), { a: n(1), b: n(idx - 1) })}
        />
      )}
    </>
  );
}
