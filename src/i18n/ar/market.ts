// قاموس نصوص سوق البيدر (العربيّة) — المصدر الوحيد لكل نصٍّ يظهر للمستخدم في شاشات السوق.
// يُستدعى بمفتاحٍ عبر tMarket، تمهيداً لإضافة الإنجليزيّة والروسيّة لاحقاً (قواميس موازية
// بالمفاتيح نفسها). المصطلحات استعارةٌ زراعيّة (الثمرة/البيدر) — تُنقل كما هي حرفاً بحرف.
// لا تُكتب الأرقام هنا؛ العرض الرقميّ بـarNum في طبقة العرض.

export const marketAr = {
  // رسائل الخطأ والتحميل (page.tsx و[id]/edit)
  errNoPermission: "لا صلاحية — هذه الشاشة للإدارة.",
  errFetchItems: "تعذّر جلب الثمار.",
  errFetchItem: "تعذّر جلب الثمرة.",
  errItemNotFound: "الثمرة غير موجودة.",
  errDoAction: "تعذّر تنفيذ الإجراء.",
  errToggleState: "تعذّر تغيير الحالة.",
  errSave: "تعذّر الحفظ.",
  loading: "جارٍ التحميل…",

  // عنوان الشاشة ومسار التنقّل (page.tsx)
  pageTitle: "ثمار البيدر",
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  crumbBaydar: "البيدر",

  // أعمدة الجدول وخلاياه (page.tsx)
  colName: "الثمرة",
  colPrice: "قيمة الثمرة",
  colStock: "المتوفّر",
  colState: "الحالة",
  colAction: "إجراء",
  pointUnit: "نقطة",
  noLimit: "بلا حدّ",
  stateActive: "مُفعَّل",
  stateInactive: "معطَّل",
  actEdit: "تعديل",
  actDeactivate: "تعطيل",
  actActivate: "تفعيل",
  actDelete: "حذف",

  // قسم بيدر الطالب في «صفحتي» (me/page.tsx)
  studentBidderTitle: "بيدري 🌾",
  studentBidderHint: "أظهِر رمزك لأمين البيدر لجَنْي أيٍّ منها.",
  studentBidderEmpty: "لا ثمار متاحة في بيدرك الآن.",
  studentBidderAfford: "يكفي رصيدك",
  studentBidderShort: "الرصيد غير كافٍ",

  // قسم بيدر أبناء الوليّ المضمَّن في «صفحتي» (me/page.tsx)
  guardianBidderFor: "بيدر",
  guardianBidderBalance: "رصيده",

  // صفحة بيدر أبناء الوليّ (bidder/page.tsx)
  guardianMotivateTitle: "كن شريكًا في تحفيز ابنك 🌱",
  guardianMotivateDesc: "أضِف ثمرةً (جائزة) إلى البيدر يجنيها ابنك بنقاطه التي يكسبها بجدّه. تقترح قيمتها، وتتكفّل بها وتُحضِرها للحلقة، وتعتمدها الإدارة. ثمرتك تُشجّعه على المثابرة.",
  noGuardianChildren: "لا أبناء مرتبطون بحسابك.",
  bidderNoItems: "لا ثمار في بيدره الآن.",
  giftPendingApproval: "تُعرَض بعد اعتماد الإدارة للقيمة.",
  giftScopeChild: "خاصّة بـ",

  // كود الحاصد (CodeSection.tsx)
  codeLabel: "رمز الحاصد",
  codeShowMine: "أظهر رمزي",
  codeShowChild: "رمز",
  codeExpiry: "ينتهي بعد",
  codeShowSteward: "أظهِر هذا الرمز لأمين البيدر.",
  codeExpired: "انتهت صلاحيّة الرمز.",
  codeReRequest: "أعد الطلب",

  // قسم ثمرات الوليّ المعلّقة (page.tsx)
  giftsTitle: "ثمرات بانتظار الموافقة",
  giftsHint: "ثمرات أضافها أولياء الأمور. اعتمِد القيمة المقترحة أو عدّلها، أو ارفض.",
  giftGeneral: "عامّة لكلّ البيدر",
  giftProposedBy: "اقترحها",
  giftApprovedValue: "القيمة المعتمَدة",
  giftApprove: "اعتماد",
  giftReject: "رفض",

  // شريط الأدوات والجدول (page.tsx)
  listHint: "قيمة الثمرة بالنقاط. المتوفّر فارغٌ = بلا حدّ. أمين البيدر لا يُدخل القيمة — تُخصَم المثبّتة هنا. تعطيلٌ لا حذف.",
  newBtn: "+ جديد",
  tableEmpty: "لا ثمار بعد — أضِف أوّل ثمرة بزرّ «+ جديد».",

  // عناوين صفحتي الإضافة والتعديل ومساراتهما (new/page.tsx و[id]/edit/page.tsx)
  newPageTitle: "ثمرةٌ جديدة",
  crumbNew: "جديدة",
  editPageTitle: "تعديل ثمرة",
  crumbEdit: "تعديل",

  // نموذج الثمرة (shared.tsx)
  formName: "الاسم",
  formNamePlaceholder: "مثال: قلم رصاص",
  formPrice: "قيمة الثمرة (نقاط)",
  formPricePlaceholder: "10",
  formStock: "المتوفّر (اتركه فارغًا = بلا حدّ)",
  formStockPlaceholder: "بلا حدّ",
  formImageUrl: "رابط الصورة (اختياريّ)",
  formImageUrlPlaceholder: "https://…",
  formSaving: "جارٍ…",
  formSaveEdit: "حفظ التعديل",
  formAdd: "إضافة",
  formCancel: "إلغاء",

  // متجر الطالب المباشر (ج٢ — /market)
  storeTitle: "متجر البيدر",
  storeEmpty: "لا ثمار متاحة الآن.",
  storeBuy: "اجنِ بـ",
  storeBought: "جُنيَ ✓",
  storePoints: "نقطة",
  storeBack: "العودة",
  storeDescription: "الوصف",
  storeStock: "المتوفّر",
  storeStockUnit: "قطعة",
  storeStockUnlimited: "غير محدود",
  storeBalance: "رصيدك",
  storeBalanceShort: "الرصيد غير كافٍ",
  storeConfirmBuy: "تأكيد الجَنْي",
  storeBuySuccess: "جُنيَ بنجاح!",
  storeBuyError: "تعذّر الجَنْي.",
  storeLoadError: "تعذّر تحميل المتجر.",

  // طلباتي (ج٢ — /market/orders)
  ordersTitle: "طلباتي",
  ordersEmpty: "لا طلبات بعد.",
  ordersLoadError: "تعذّر تحميل الطلبات.",
  ordersDate: "التاريخ",
  ordersItem: "الثمرة",
  ordersPaid: "النقاط المدفوعة",
  ordersStatus: "الحالة",
  ordersPending: "بانتظار الاستلام",
  ordersDelivered: "تمّ الاستلام",

  // ج-١٢ب: نموذج البند المحدَّث
  formDescription: "الوصف (اختياريّ)",
  formDescriptionPlaceholder: "وصفٌ قصير للثمرة…",
  formSortOrder: "الترتيب",
  formCategory: "التصنيف (اختياريّ)",
  formCategoryNone: "— بلا تصنيف —",
  formImages: "الصور (حتى ٤)",
  formImageUpload: "رفع صورة",
  formImageUploading: "جارٍ الرفع…",
  formImageUploadError: "تعذّر رفع الصورة.",
  formImageRemove: "حذف",

  // ج-١٢ب: إدارة التصنيفات
  catsPageTitle: "تصنيفات البيدر",
  catsNewBtn: "+ تصنيفٌ جديد",
  catsTableEmpty: "لا تصنيفات بعد.",
  catColName: "الاسم",
  catColSort: "الترتيب",
  catColState: "الحالة",
  catColAction: "إجراء",
  catFormName: "اسم التصنيف",
  catFormNamePlaceholder: "مثال: قرطاسية",
  catFormSort: "الترتيب",
  catActive: "نشط",
  catInactive: "معطَّل",
  catActEdit: "تعديل",
  catActDeactivate: "تعطيل",
  catActActivate: "تفعيل",
  catFormSave: "حفظ",
  catFormSaving: "جارٍ…",
  catFormCancel: "إلغاء",
  catErrFetch: "تعذّر جلب التصنيفات.",
  catErrSave: "تعذّر الحفظ.",
  catErrToggle: "تعذّر تغيير الحالة.",
  catsLinkFromAdmin: "التصنيفات",

  // ج-١٢ب: إدارة الطلبات
  adminOrdersPageTitle: "طلبات البيدر",
  adminOrdersEmpty: "لا طلبات بعد.",
  adminOrdersLoadError: "تعذّر تحميل الطلبات.",
  adminOrdersColStudent: "الطالب",
  adminOrdersColItem: "الثمرة",
  adminOrdersColPaid: "النقاط",
  adminOrdersColDate: "التاريخ",
  adminOrdersColStatus: "الحالة",
  adminOrdersColAction: "إجراء",
  adminOrdersPending: "بانتظار التسليم",
  adminOrdersDelivered: "مُسلَّم",
  adminOrdersDeliver: "تسليم",
  adminOrdersDelivering: "جارٍ…",
  adminOrdersDeliverErr: "تعذّر التسليم.",
  adminOrdersLinkFromAdmin: "الطلبات",

  // فلتر التصنيف في صفحة الطالب
  storeCatAll: "الكلّ",

  // ج-١٢ب: نطاق البند (scope)
  formScope: "النطاق",
  scopeAll: "الجميع",
  scopeCircles: "الحلقات",
  scopeMuddakir: "المدّكر",

  // ج-١٢ج: موافقة وليّ الأمر
  storePendingGuardian: "أُرسل لوليّ أمرك للموافقة",
  storePendingGuardianHint: "لن تُخصَم نقاطك حتى يوافق وليّ أمرك.",
  storeRequestSent: "الطلب في انتظار موافقة وليّ أمرك ✓",
  guardianRequestsTitle: "طلبات البيدر",
  guardianRequestsEmpty: "لا طلبات معلّقة.",
  guardianRequestsLoadError: "تعذّر تحميل الطلبات.",
  guardianRequestStudent: "الابن",
  guardianRequestItem: "الثمرة",
  guardianRequestPoints: "النقاط",
  guardianRequestDate: "التاريخ",
  guardianRequestApprove: "موافقة",
  guardianRequestReject: "رفض",
  guardianRequestApproving: "جارٍ…",
  guardianRequestApproveErr: "تعذّر تنفيذ الإجراء.",
  studentRequestsTitle: "طلباتي المعلّقة",
  studentRequestsEmpty: "لا طلبات معلّقة.",
  studentRequestsCancel: "إلغاء",
  studentRequestStatusPending: "بانتظار الموافقة",
  studentRequestStatusApproved: "مقبول",
  studentRequestStatusRejected: "مرفوض",
  studentRequestStatusCancelled: "ملغى",
} as const;

/** مفاتيح قاموس سوق البيدر (للتحقّق الثابت عند الاستدعاء). */
export type MarketKey = keyof typeof marketAr;

/** يُرجع النصّ العربيّ لمفتاحٍ من قاموس سوق البيدر. */
export function tMarket(key: MarketKey): string {
  return marketAr[key];
}
