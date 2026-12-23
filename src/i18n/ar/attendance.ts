// قاموس نصوص شاشة رصد الحضور (العربيّة). الاتّجاه RTL.

export const attendanceAr = {
  everyonePresent: "الجميع حاضرون. أشِّر الغائب فقط.",
  selectCircle: "— اختر حلقة —",
  sync: "مزامنة",
  saveBtn: "حفظ الرصد",
  title: "رصد الحضور",
  crumbHome: "الرئيسة",
  crumbOperate: "التشغيل",
  crumbSelf: "الحضور",
  shortPRESENT: "ح",
  shortABSENT_UNEXCUSED: "غ",
  shortLATE: "ت",
  shortLEFT_NO_PERMISSION: "س",
  stPRESENT: "حاضر",
  stABSENT_UNEXCUSED: "غائب",
  stLATE: "متأخر",
  stLEFT_NO_PERMISSION: "خرج بلا إذن",
  syncPending: "مزامنة الرصد المؤجَّل ({n})",
  synced: "تمّت مزامنة الرصد المؤجَّل.",
  needLogin: "سجّل الدخول أوّلاً.",
  circlesFailed: "لم تُحمَّل الحلقات.",
  saveFailed: "لم يُحفظ الرصد. أعد المحاولة.",
  requestFailed: "لم يُرسل الطلب. أعد المحاولة.",
  savedMsg: "حاضر {p} · غائب أو معذور {a}",
  offlineSaved: "لا اتصال. حُفظ على جهازك، وسيُرسل عند عودة الشبكة.",
  sumPresent: "حاضرون",
  sumAbsent: "غائبون",
  sumSubmitted: "مرفوعة {n} من {t}",
  emptyTitle: "لا حلقات ترصدها",
  emptyHint: "لم تُسنَد إليك حلقة بعد.",
  submitted: "مرفوع ✓",
  listFailed: "لم تُحمَّل القائمة.",
  noStudents: "لا طلاب في هذه الحلقة.",
  excused: "معتمَد",
  allPresent: "الجميع حاضرون ما لم تغيّرهم",
  submitCircle: "ارفع حضور الحلقة",
  date: "التاريخ",
} as const;

export type AttendanceKey = keyof typeof attendanceAr;
export function tAttendance(key: AttendanceKey): string {
  return attendanceAr[key];
}
