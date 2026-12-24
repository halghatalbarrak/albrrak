"use client";

import type { AttendanceStatus } from "@prisma/client";
import { num } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";
import s from "./student-record.module.css";

const ATT_TONE: Record<AttendanceStatus, string> = {
  PRESENT: s.good, LEFT_EARLY: s.good, LATE: s.mid, ABSENT_EXCUSED: s.mid, PRE_EXCUSED: s.mid, ABSENT_UNEXCUSED: s.bad, LEFT_NO_PERMISSION: s.bad,
};

/** علامات السجلّ اليوميّ، واحدةٌ في كلّ جداوله: ✓ تمّ، ✗ لم يتمّ، ورقم المراجعة كما هو، و«—» لغير المسجّل. */
export function useRecordMarks() {
  const t = useT("journey"), tu = useT("unified");
  const locale = useLocale();
  const none = <span className={s.none} role="img" aria-label={t("missing")}>—</span>;
  const mark = (ok: boolean) => <span className={ok ? s.good : s.bad} role="img" aria-label={t(ok ? "done" : "notDone")}>{ok ? "✓" : "✗"}</span>;
  return {
    none, mark,
    markOrNone: (ok: boolean | null) => (ok === null ? none : mark(ok)),
    attendance: (status: AttendanceStatus | null) => (status ? <span className={ATT_TONE[status]}>{tu(`att${status}`)}</span> : none),
    murajaah: (done: boolean | null, count: number | null) =>
      done === null ? none : done && count !== null ? <b className={s.good}><bdi>{num(count, locale)}</bdi></b> : mark(done),
  };
}

/** بطاقات الخلاصة فوق الجدول. */
export function RecordTiles({ items, testId }: { items: [label: string, value: string][]; testId?: string }) {
  return <div className={s.sum} data-testid={testId}>{items.map(([label, value]) => <div key={label}><b>{value}</b><span>{label}</span></div>)}</div>;
}
