import { countOf, kindOf, PERIODS, type Level, type MarkKind, type Period } from "@/lib/hafiz-follow";
import { spanText } from "@/i18n/span";
import { useLocale, useT } from "@/i18n/useT";
import { num } from "@/lib/ui-format";
import s from "./follow.module.css";

export const LEVEL_CLASS: Record<Level, string> = { regular: s.regular, wavering: s.wavering, cut: s.cut, new: s.new, excused: s.excusedText };
const KINDS: MarkKind[] = ["done", "partial", "none", "excused", "waiting"];
/** لون الأسبوع بنسبته، فيُسمّى بتصنيفه لا بحال يوم. */
const WEEK_NAME = { done: "lregular", partial: "lwavering", none: "lcut", excused: "excused", waiting: "waiting", out: "out" } as const;

/** أزرار المدّة: شهر، و3 أشهر، و6 أشهر. */
export function Periods({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const t = useT("hafizFollow"), locale = useLocale();
  return (
    <div className={s.periods} role="group" aria-label={t("period")}>
      {(Object.keys(PERIODS) as Period[]).map((p) => (
        <button key={p} type="button" aria-pressed={p === value} onClick={() => onChange(p)}>{spanText({ years: 0, months: PERIODS[p].months, days: 0 }, locale)}</button>
      ))}
    </div>
  );
}

export function Legend({ weeks = false }: { weeks?: boolean }) {
  const t = useT("hafizFollow");
  return <p className={s.legend}>{KINDS.map((k) => <span key={k}><i className={s[k]} aria-hidden />{t(weeks ? WEEK_NAME[k] : k)}</span>)}</p>;
}

/** مربّعات المدّة، ووصفها نصّاً لقارئ الشاشة: كم يوماً في كلّ حال. */
export function Squares({ kinds, marks, weeks }: { kinds: MarkKind[]; marks: string; weeks: boolean }) {
  const t = useT("hafizFollow"), locale = useLocale();
  const label = KINDS.filter((k) => countOf(marks, k)).map((k) => `${t(k)}: ${num(countOf(marks, k), locale)}`).join(" · ");
  return (
    <div className={`${s.squares} ${weeks ? s.byWeek : s.byDay}`} role="img" aria-label={label || t("out")} data-testid="squares">
      {kinds.map((k, i) => <i key={i} className={s[k]} data-kind={k} />)}
    </div>
  );
}
export const dayKinds = (marks: string): MarkKind[] => [...marks].map(kindOf);
