import type { KhatmKey } from "../ar/khatm";

export const khatmEn: Record<KhatmKey, string> = {
  title: "Expected khatmah",
  short: "Khatmah",
  remaining: "{span} left",
  due: "The date has arrived",
  AHEAD: "↑ Improving: will finish {span} earlier",
  BEHIND: "↓ Behind: the date moved back by {span}",
  SAME: "= On pace",
  NOT_ENOUGH: "Not enough to compare",
  done: "Completed: {pct}",
  unknown: "Not set yet: {why}",
  NO_TRACK: "the memorization track has not started",
  INSUFFICIENT_DATA: "fewer than 10 recorded days",
  NO_PROGRESS: "too little new memorization in the last 30 days",
  PAUSED: "new memorization is paused for review",
  COMPLETE: "Khatmah completed ✓",
  failed: "Could not calculate the date",
  noHolidays: "Annual holidays are not counted",
  holidaysThrough: "Holidays counted up to {date}",
  messageLine: "Expected khatmah, in sha Allah: {hijri} ({gregorian}), {remaining}",
  about: "about {span}",
};
