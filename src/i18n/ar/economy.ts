// قاموس نصوص اقتصاد النقاط (العربيّة) — المصدر الوحيد لكل نصٍّ يظهر للمستخدم في شاشات
// الإدارة » النقاط. يُستدعى بمفتاحٍ عبر tEconomy، تمهيداً لإضافة الإنجليزيّة والروسيّة لاحقاً
// (قواميس موازية بالمفاتيح نفسها). لا تُكتب الأرقام هنا؛ العرض الرقميّ بـarNum في طبقة العرض.

export const economyAr = {
  // عناوين الشاشات ومسار التنقّل (crumbs)
  listTitle: "بنود النقاط",
  newTitle: "بندٌ جديد",
  editTitle: "تعديل بند",
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  crumbPoints: "النقاط",
  crumbNew: "جديد",
  crumbEdit: "تعديل",

  // حالات التحميل والأخطاء
  loading: "جارٍ التحميل…",
  errNoPermission: "لا صلاحية — هذه الشاشة للإدارة.",
  errFetchItems: "تعذّر جلب البنود.",
  errFetchItem: "تعذّر جلب البند.",
  errToggle: "تعذّر تغيير الحالة.",
  errSave: "تعذّر الحفظ.",
  errItemNotFound: "البند غير موجود.",

  // أعمدة الجدول
  colName: "البند",
  colValue: "القيمة",
  colSource: "المصدر",
  colLimit: "الحدّ",
  colState: "الحالة",
  colAction: "إجراء",

  // عرض الحدّ والحالة
  noLimit: "بلا حدّ",
  stateActive: "مُفعَّل",
  stateInactive: "معطَّل",

  // أزرار الجدول والقائمة
  edit: "تعديل",
  deactivate: "تعطيل",
  activate: "تفعيل",
  delete: "حذف",
  newItem: "+ بند جديد",
  listEmpty: "لا بنود بعد — أضِف أوّل بند بزرّ «+ بند جديد».",

  tabAll: "الكل",
  tabEarn: "كسب",
  tabDeduct: "خصم",
  hint: "اضغط على البند لتعديله أو حذفه",
  toggleItem: "تفعيل «{name}»",
  confirmDelete: "حذف بند «{name}»؟",
  retry: "إعادة المحاولة",

  // مصدر المنح (SOURCE_AR)
  sourceAuto: "تلقائيّ (النظام)",
  sourceTeacher: "المعلّم",
  sourceAdmin: "الإدارة",

  // فترة الحدّ (PERIOD_AR)
  periodDay: "يوميّ",
  periodWeek: "أسبوعيّ",
  periodNone: "بلا حدّ",

  // أنواع الأحداث للربط التلقائيّ (EVENT_AR)
  eventAttendance: "حضور (عامّ — خامد، استعمل المفصّلة)",
  eventHizbExamPass: "اجتياز الحزب",
  eventStageExamPass: "اجتياز اختبار المرحلة",
  eventDailyHarvest: "إتمام الحصاد اليوميّ",
  eventPromotion: "ترقية/انتقال المرحلة",
  eventQaidahComplete: "إتمام القاعدة المدنية",
  eventAttendancePresent: "حضور: حاضر",
  eventAttendanceLate: "حضور: متأخّر",
  eventAttendanceAbsent: "حضور: غائب",
  eventAttendanceLeftNoPermission: "حضور: خرج بدون إذن",
  eventHifzDone: "الحفظ: أتقن",
  eventHifzMissed: "الحفظ: لم يُتقن",
  eventTarseekhDone: "الترسيخ: تمّ",
  eventTarseekhMissed: "الترسيخ: لم يتمّ",
  eventMurajaahDone: "المراجعة: تمّت",
  eventMurajaahMissed: "المراجعة: لم تتمّ",
  eventHifzExtra: "الحفظ: زيادة",
  eventTarseekhExtra: "الترسيخ: زيادة",
  eventMurajaahExtra: "المراجعة: زيادة",

  // حقول النموذج (EconomyForm)
  fieldName: "الاسم",
  fieldNamePlaceholder: "مثال: إتقان الحفظ",
  fieldValue: "القيمة (موجب كسب / سالب خصم)",
  fieldValuePlaceholder: "5 أو -2",
  fieldSource: "مصدر المنح",
  fieldPeriod: "فترة الحدّ",
  fieldLimitCount: "عدد المرّات في الفترة",
  fieldLimitCountPlaceholder: "مثال: 1",
  fieldEvent: "الحدث المربوط (يمنحه النظام تلقائياً)",

  // أزرار النموذج
  saving: "جارٍ…",
  saveEdit: "حفظ التعديل",
  add: "إضافة",
  cancel: "إلغاء",

  // «واقع النقاط»
  realTitle: "واقع النقاط",
  realFailed: "تعذّر تحميل التقرير.",
  realDay: "نقاط الطالب في يوم الحلقة",
  realRecent: "آخر 30 يوماً",
  realAll: "منذ البداية",
  realAverage: "المتوسّط",
  realMedian: "الوسيط",
  realBest: "أعلى يوم",
  realReached: "طلابٌ بلغوا {n} في يوم",
  realTimes: "عدد مرّات بلوغ {n}",
  realDays: "أيّام الطلاب المحسوبة",
  realDayNote: "يُحسب كلّ يوم حلقةٍ حضره الطالب أو نال فيه نقاطاً، بعد الخصم. ومن حضر بلا نقاطٍ فيومه صفر.",
  realTop: "أعلى 10 أرصدة",
  realStudent: "الطالب",
  realSince: "بدأ يجمع",
  realBalance: "الرصيد",
  realMonths: "الممنوح كلّ شهر",
  realMonth: "الشهر",
  realGranted: "مُنح",
  realLeft: "لم يُصرف",
  realMonthsNote: "الأقدم يُصرف أوّلاً: «لم يُصرف» هو ما بقي في أرصدة الطلاب من نقاط ذلك الشهر.",
  realItems: "كلّ بندٍ خلال آخر 30 يوماً",
  realGrantedTimes: "مرّات المنح",
  realNone: "لا نقاط بعد.",
} as const;

/** مفاتيح قاموس اقتصاد النقاط (للتحقّق الثابت عند الاستدعاء). */
export type EconomyKey = keyof typeof economyAr;

/** يُرجع النصّ العربيّ لمفتاحٍ من قاموس اقتصاد النقاط. */
export function tEconomy(key: EconomyKey): string {
  return economyAr[key];
}
