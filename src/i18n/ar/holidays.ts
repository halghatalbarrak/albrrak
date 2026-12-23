// نصوص صفحة الإجازات السنويّة.
export const holidaysAr = {
  title: "الإجازات السنوية",
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  intro: "أيام هذه الإجازات لا تُحسب في تاريخ الختمة المتوقّع. الجمعة والسبت مستثنيان دائماً فلا تُضِفهما.",
  name: "اسم الإجازة",
  from: "من تاريخ",
  to: "إلى تاريخ",
  add: "إضافة",
  save: "حفظ",
  cancel: "إلغاء",
  edit: "تعديل",
  remove: "حذف",
  confirmRemove: "تأكيد الحذف؟",
  empty: "لم تُدخل إجازات بعد.",
  loadFailed: "لم تُحمَّل الإجازات.",
  retry: "أعد المحاولة",
  failed: "لم يُنفَّذ. أعد المحاولة.",
  noPermission: "هذه الشاشة للإدارة.",
} as const;

export type HolidaysKey = keyof typeof holidaysAr;
