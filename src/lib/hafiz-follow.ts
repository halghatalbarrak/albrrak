// «متابعة الحفّاظ» و«مسيرة الحافظ»: حساب الالتزام من علامات الأيّام. دوالّ نقيّة، والأيّام من hafizDays في الخادم.
// العلامات نصٌّ: حرفٌ لكلّ يوم، والأوّل اليوم الجاري ثمّ ما قبله.
import { addDays, hijriMonthDays } from "./hijri-month";

/** أتمّ (ومنه المقضيّ) · ناقص: سجّل ولم يُتمّ · لم يُسجَّل شيء · معذور · لم يُحسم (اليوم الجاري، أو ما زال قضاؤه ممكناً) · خارج قيده. */
export const MARK = { done: "D", partial: "P", none: "N", excused: "E", waiting: "W", out: "-" } as const;
export type MarkKind = keyof typeof MARK;
const KIND_OF = Object.fromEntries(Object.entries(MARK).map(([k, v]) => [v, k])) as Record<string, MarkKind>;
export const kindOf = (mark: string | undefined): MarkKind => KIND_OF[mark ?? "-"] ?? "out";
export const countOf = (marks: string, kind: MarkKind): number => marks.split(MARK[kind]).length - 1;

/** أيّام المدّة. الثلاثة والستّة أسابيع كاملة: مربّعٌ لكلّ أسبوع. */
export const PERIODS = { month: { days: 30, months: 1 }, three: { days: 91, months: 3 }, six: { days: 182, months: 6 } } as const;
export type Period = keyof typeof PERIODS;

export const REGULAR = 80;
export const WAVERING = 50;
/** أقلّ ما يُصنَّف به: سبعة أيّامٍ محسوبة. */
export const MIN_DAYS = 7;

/** «جديد»: أيّامه لا تكفي للحكم. «معذور»: لا تكفي لأنّ أكثر المدّة عذر. */
export type Level = "regular" | "wavering" | "cut" | "new" | "excused";

/** من الأيّام المحسوبة: ما أتمّه من كلّ ما أُتمّ أو فات. المعذور وما لم يُحسم وما قبل التحاقه خارجها. */
export function commitment(marks: string): { done: number; total: number; pct: number | null } {
  const done = countOf(marks, "done"), total = done + countOf(marks, "partial") + countOf(marks, "none");
  return { done, total, pct: total ? Math.round((done / total) * 100) : null };
}
const byPct = (pct: number) => (pct >= REGULAR ? "regular" : pct >= WAVERING ? "wavering" : "cut");

export function levelOf(marks: string): Level {
  const { total, pct } = commitment(marks);
  if (total >= MIN_DAYS) return byPct(pct!);
  return total + countOf(marks, "excused") >= MIN_DAYS ? "excused" : "new";
}

/** مربّعٌ لكلّ سبعة أيّام، والأوّل آخر أسبوع. لونه بنسبة أيّامه المحسوبة. */
export function weekKinds(marks: string): MarkKind[] {
  return Array.from({ length: Math.ceil(marks.length / 7) }, (_, i) => {
    const week = marks.slice(i * 7, i * 7 + 7), { pct } = commitment(week);
    if (pct !== null) return ({ regular: "done", wavering: "partial", cut: "none" } as const)[byPct(pct)];
    return week.includes(MARK.excused) ? "excused" : week.includes(MARK.waiting) ? "waiting" : "out";
  });
}

/** أيّامٌ متتالية أتمّها إلى الآن. العذر وما لم يُحسم لا يقطعانها ولا يزيدانها. */
export function streakOf(marks: string): number {
  let n = 0;
  for (const m of marks) {
    if (m === MARK.done) n++;
    else if (m === MARK.partial || m === MARK.none) break;
  }
  return n;
}

export type Standing = { kind: "cut" | "streak" | "last"; days: number } | { kind: "never" };
const CUT_FROM = 3, STREAK_FROM = 7;
/** سطر حاله: منقطعٌ منذ كم يوم، أو متتالٍ كم يوماً، أو متى آخر وردٍ أتمّه. */
export function standing(marks: string): Standing {
  const last = marks.indexOf(MARK.done);
  const { total: missed } = commitment(last < 0 ? marks : marks.slice(0, last));
  if (missed >= CUT_FROM) return { kind: "cut", days: missed };
  if (last < 0) return { kind: "never" };
  const streak = streakOf(marks);
  return streak >= STREAK_FROM ? { kind: "streak", days: streak } : { kind: "last", days: last };
}

const DAY = 86_400_000;
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** الأشهر الهجريّة من الشهر الجاري إلى شهر التحاقه، الأحدث أوّلاً: أيّام كلٍّ منها. */
export function hijriMonths(today: string, joined: string): string[][] {
  const out: string[][] = [];
  for (let at = today; ; at = addDays(out.at(-1)![0]!, -1)) {
    if (out.length && at < joined) return out;
    out.push(hijriMonthDays(at));
  }
}
/** علامات أيّامٍ بعينها. ما لم يأتِ أو سبق التحاقه «خارج». */
export const marksOf = (marks: string, today: string, days: readonly string[]): string =>
  days.map((d) => { const i = daysBetween(d, today); return i < 0 ? MARK.out : marks[i] ?? MARK.out; }).join("");
