// بطاقة الختمة المتوقّعة.
export const khatmAr = {
  title: "الختمة المتوقعة",
  short: "الختمة",
  remaining: "بقي {span}",
  due: "حلّ الموعد",
  AHEAD: "↑ تحسن: سيختم قبل الموعد بـ{span}",
  BEHIND: "↓ تأخر: تأخر موعده {span}",
  SAME: "= على وتيرته",
  NOT_ENOUGH: "لا يكفي للمقارنة",
  done: "المنجز {pct}",
  unknown: "لم يُحدَّد بعد: {why}",
  NO_TRACK: "لم يبدأ مسار الحفظ",
  INSUFFICIENT_DATA: "سجله أقل من 10 أيام",
  NO_PROGRESS: "حفظه الجديد في آخر 30 يوماً لا يكفي للتقدير",
  PAUSED: "متوقف عن الحفظ الجديد للمراجعة",
  COMPLETE: "أتمّ الختمة ✓",
  failed: "تعذّر حساب الموعد",
  noHolidays: "لم تُحسب الإجازات السنوية",
  holidaysThrough: "حُسبت الإجازات المُدخلة حتى {date}",
  messageLine: "الختمة المتوقعة بإذن الله: {hijri} الموافق {gregorian}، {remaining}",
  sponsored: "الختمة المتوقعة لمن تكفلهم",
  sponsoredNone: "لم تُربط بك حلقة بعد.",
  sponsoredStudent: "طالب {n}",
  about: "نحو {span}",
} as const;

export type KhatmKey = keyof typeof khatmAr;
