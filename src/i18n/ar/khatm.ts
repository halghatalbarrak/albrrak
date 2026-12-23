// نصوص تاريخ الختمة المتوقّع.
export const khatmAr = {
  NO_TRACK: "لم يُحدَّد مسار بعد",
  INSUFFICIENT_DATA: "لا تكفي البيانات لتقدير التاريخ",
  COMPLETE: "أتمّ الختمة ✓",
  noHolidays: "لم تُحسب الإجازات السنوية",
  holidaysThrough: "حُسبت الإجازات المُدخلة حتى {date}",
} as const;

export type KhatmKey = keyof typeof khatmAr;
