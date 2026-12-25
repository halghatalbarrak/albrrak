// قاموس نصوص إدارة المستخدمين (العربيّة) — النصوص المكتوبة مباشرةً في صفحتَي
// src/app/admin/users/page.tsx و src/app/admin/users/new/page.tsx.
// يُستدعى بمفتاحٍ عبر tUsers، تمهيداً لإضافة لغاتٍ أخرى لاحقاً (قواميس موازية بالمفاتيح نفسها).
// النصوص الآتية من "./shared" (ROLE_AR وMUDDAKIR_*) لا تُنقل هنا — لها قاموسها القائم.

export const usersAr = {
  // رسائل الخطأ/النجاح (page.tsx)
  errNoPermission: "لا صلاحية — إدارة المستخدمين للمشرف العام والمدير التقنيّ فقط.",
  errLoad: "تعذّر جلب المستخدمين.",
  errImpersonate: "تعذّر بدء الانتحال.",
  errToggleActive: "تعذّر تغيير الحالة.",
  errReset: "تعذّرت إعادة التعيين.",
  errSaveRoles: "تعذّر حفظ الأدوار.",
  resetLinkTitlePrefix: "رابط إعادة تعيين كلمة سرّ: ", // يليه اسم المستخدم
  saveRolesPartialPrefix: "حُفظت الأدوار العامّة، وتعذّر حفظ أدوار مُدَّكِر: ", // يليه الخطأ

  // أعمدة الجدول (page.tsx)
  colName: "الاسم",
  colPhone: "الجوال",
  colRoles: "الأدوار",
  colState: "الحالة",
  colAction: "إجراء",
  badgeStudent: "طالب",
  stateActive: "مُفعّل",
  stateDisabled: "معطَّل",

  // أزرار الصفّ (page.tsx)
  btnImpersonate: "انتحال",
  btnPreview: "عرض كما يراه",
  btnRoles: "الأدوار",
  btnReset: "إعادة تعيين",
  btnDisable: "تعطيل",
  btnEnable: "تفعيل",

  // AppShell والعنوان (page.tsx)
  shellTitle: "المستخدمون",
  crumbHome: "الرئيسة",
  crumbUsers: "المستخدمون",

  // حالات التحميل والفراغ والوصف (page.tsx)
  loading: "جارٍ التحميل…",
  intro: "إضافة كادرٍ · تعطيل/تفعيل (لا حذف) · تعديل الأدوار · إعادة تعيين كلمة السرّ.",
  btnNew: "+ جديد",
  btnCloseLink: "إغلاق",
  tableEmpty: "لا مستخدمين.",

  // نافذة تعديل الأدوار (page.tsx)
  rolesModalTitlePrefix: "أدوار: ", // يليه اسم المستخدم
  btnSave: "حفظ",
  btnCancel: "إلغاء",
  adminActorNote: "إجراؤك يُرسَل للاعتماد.",

  // بحث وتبويبات (page.tsx)
  searchPlaceholder: "ابحث بالاسم أو الجوال…",
  tabAll: "الكل",
  tabStaff: "الكادر",
  tabGuardians: "الأولياء",
  tabStudents: "الطلاب",
  tabNameless: "بلا اسم",

  // قسم «المستفيدون» في نافذة الأدوار
  beneficiarySection: "المستفيدون",
  roleGuardian: "وليّ أمر",
  roleStudent: "طالب",
  guardianLinkedChildren: "الأبناء المرتبطون:",
  guardianCannotRemove: "لا يمكن إزالة دور «وليّ أمر» طالما المستخدم مرتبطٌ بأبناء.",
  studentUnder13: "الحساب دون 13 سنة — لا يُمنح دور «طالب» يدويّاً.",
  studentNoBirthdate: "تاريخ الميلاد مجهول — يُضاف الدور يدويّاً بحذر.",
  muddakirHafizLabel: "حافظ مُدَّكِر",
  muddakirHafizLink: "فتح ملف الحافظ",
  muddakirHafizNone: "لم يُسجَّل في مُدَّكِر",

  // نافذة اكتمال الاسم
  namePromptTitle: "أكمل اسمك",
  namePromptBody: "لم يُسجَّل اسمك بعد. أدخل اسمك كما في الهوية لتُكمل إعداد حسابك.",
  namePromptLabel: "الاسم",
  namePromptSave: "حفظ",
  namePromptSkip: "لاحقاً",

  // تعديل البيانات (edit modal)
  btnEdit: "تعديل",
  errEdit: "تعذّر تعديل بيانات المستخدم.",
  editModalTitlePrefix: "تعديل: ",
  fieldNameLabel: "الاسم",
  fieldPhoneLabel: "الجوال",
  fieldStateLabel: "الحالة",
  stateActiveLabel: "مُفعَّل",
  stateDisabledLabel: "معطَّل",
  btnSaveEdit: "حفظ التعديلات",

  // حذف المستخدم
  btnDelete: "حذف",
  errDelete: "تعذّر حذف المستخدم.",
  deleteConfirmMsg: "سيُحذف المستخدم حذفاً ناعماً ولن يظهر في القائمة. هل تريد المتابعة؟",
  btnConfirmDelete: "تأكيد الحذف",

  // ⋯ قائمة
  menuMore: "⋯",

  // أيقونة تعارض الأدوار
  conflictTooltip: "تعارض في الأدوار",

  // صفحة إضافة كادر (new/page.tsx)
  errCreate: "تعذّر إنشاء الكادر.",
  createRolesPartialPrefix: "أُنشئ الحساب، وتعذّر تعيين أدوار مُدَّكِر: ", // يليه الخطأ
  newShellTitle: "إضافة كادر",
  crumbUsersNav: "المستخدمون",
  // admin/under-13
  under13Note: "هذه الحسابات مُنشأةٌ قبل تطبيق م4، ومحجوبٌ دخولها تلقائيًّا. لا حذف — الكشف فقط. تاريخ الميلاد الفارغ لا يمنع الدخول — يظهر هنا للاستكمال.",
  under13ErrLoad: "تعذّر التحميل.",
  under13EmptyUnder: "لا حسابات دون 13 سنة.",
  under13EmptyNoBd: "لا حسابات بتاريخ ميلاد مفقود.",

  crumbNewStaff: "كادر جديد",
  createdTitle: "أُنشئ الكادر ✓ — أرسِل له رابط التفعيل في واتساب",
  createdHint: "انسخ الرابط الآن؛ لن يظهر مرّةً أخرى.",
  btnBackToList: "رجوع للقائمة",
  fieldName: "الاسم",
  placeholderName: "اسم الكادر",
  fieldPhone: "الجوال",
  placeholderPhone: "9665… أو 05…",
  fieldRoles: "الأدوار",
  btnSaving: "جارٍ…",
  btnCreate: "إنشاء",
} as const;

/** مفاتيح قاموس إدارة المستخدمين (للتحقّق الثابت عند الاستدعاء). */
export type UsersKey = keyof typeof usersAr;

/** يُرجع النصّ العربيّ لمفتاحٍ من قاموس إدارة المستخدمين. */
export function tUsers(key: UsersKey): string {
  return usersAr[key];
}
