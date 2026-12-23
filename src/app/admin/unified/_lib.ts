import { formatAyah } from "@/lib/format";
import { isCircleDay } from "@/lib/hijri-month";
import type { Locale } from "@/lib/locale";
import { num } from "@/lib/ui-format";
import type { Bound, PanelDetail, Student } from "./_types";

/** نتيجة مهمّة: تمّ، لم يتمّ، لم تُسجَّل. */
export type Result = boolean | null;

export const isHere = (s: Student): boolean => s.attendanceStatus === "PRESENT" || s.attendanceStatus === "LATE";

/** المهامّ الثلاث للطالب بترتيبها؛ required=false مهمّةٌ ليست في خطّة يومه. */
export function tasksOf(s: Student, detail: PanelDetail | null | undefined, date: string): { result: Result; required: boolean }[] {
  if (s.program === "QAIDAH_MADANIYYAH") {
    // محرّك القاعدة المدنية يسجّل تقييماً واحداً في اليوم يشمل الدرس وتطبيقه ومراجعته.
    const r = s.qaidahResult === "MASTERED" ? true : s.qaidahResult === "NOT_MASTERED" ? false : null;
    const required = s.qaidahResult !== "DEFERRED" && !detail?.qaidah?.graduated && !detail?.qaidah?.locked;
    return [0, 1, 2].map(() => ({ result: r, required }));
  }
  if (s.program !== "MARAQI") return [];
  const t = detail?.today;
  const live = !s.deferredToday && (!t || t.status === "ACTIVE");
  const hifz = t?.newHifz ? t.newHifz.kind === "NEW" || t.newHifz.kind === "REPEAT" : !s.noTrack;
  const tarseekh = t ? t.hasTarsikh : (s.required?.tarseekhCount ?? 0) > 0;
  const murajaah = t ? t.hasMuraja && (t.murajaah?.totalStock ?? 0) > 0 : (s.required?.khums ?? 0) > 0 && isCircleDay(date);
  return [
    { result: s.hifzMastered ?? (s.todayHifzDone ? true : null), required: live && hifz },
    { result: s.tarseekhDone, required: live && tarseekh },
    { result: s.murajaahDone ?? null, required: live && murajaah },
  ];
}

export type RowState = "left" | "done" | "away";

/** بقي: لم يكتمل رصده · أُنجز: حاضرٌ اكتملت مهامّه · غائب: غائبٌ أو مستأذن أو خرج. */
export function rowState(s: Student, detail: PanelDetail | null | undefined, date: string): RowState {
  if (!s.attendanceStatus) return "left";
  if (!isHere(s)) return "away";
  return tasksOf(s, detail, date).every((t) => !t.required || t.result !== null) ? "done" : "left";
}

/** عددٌ بإشارته، معزول الاتّجاه: «+٥» و«−٢». */
export const signed = (n: number, locale: Locale): string =>
  `\u2066${n > 0 ? "+" : n < 0 ? "−" : ""}${num(Math.abs(n), locale)}\u2069`;

/** نطاق وحدةٍ أو وحداتٍ متتالية باسم السورة (عربيّاً دائماً) وأرقام اللغة. */
export function rangeText(bounds: Bound[], locale: Locale): string {
  if (!bounds.length) return "—";
  const last = bounds[bounds.length - 1];
  const text = formatAyah(bounds[0].fromSurah, bounds[0].fromAyah, last.toSurah, last.toAyah);
  return locale === "ar" ? text : text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
}
