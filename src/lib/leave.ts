// استئذانٌ ليومٍ أو لمدّةٍ أو متكرّرٌ أسبوعيّاً — دوالّ نقيّة على أيّام مكّة (YYYY-MM-DD).
import { isClassDay, type HolidayRange } from "./circle-days";
import { addDays } from "./hijri-month";

export const LEAVE_MAX_MONTHS = 4;

export interface LeaveSpan {
  from: string;
  /** شاملٌ. */
  to: string;
  /** أيّام الأسبوع المتكرّرة (٠ = الأحد)، أو null لكلّ أيّام المدّة. */
  weekdays: number[] | null;
  /** أُلغي ما بقي منه من هذا اليوم. */
  cancelledFrom: string | null;
}

/** اليوم نفسه بعد n شهر ميلاديّ، أو آخر الشهر إن لم يكن فيه. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

export const leaveCovers = (l: LeaveSpan, day: string): boolean =>
  l.from <= day && day <= l.to && (!l.cancelledFrom || day < l.cancelledFrom)
  && (!l.weekdays || l.weekdays.includes(new Date(`${day}T00:00:00Z`).getUTCDay()));

/** أيّام الحلقات التي يشملها، بلا جمعةٍ ولا سبتٍ ولا إجازة. */
export function leaveDays(l: LeaveSpan, holidays: readonly HolidayRange[]): string[] {
  const out: string[] = [];
  for (let d = l.from; d <= l.to; d = addDays(d, 1)) if (leaveCovers(l, d) && isClassDay(d, holidays)) out.push(d);
  return out;
}
