// قاموس نصوص شاشات الحلقات (الإدارة) — العربيّة. المصدر الوحيد لكل نصٍّ يظهر للمستخدم
// في صفحات admin/circles. يُستدعى بمفتاحٍ عبر tCircles، تمهيداً لإضافة لغاتٍ موازيةٍ لاحقاً
// بالمفاتيح نفسها. لا تُكتب الأرقام هنا؛ العرض الرقميّ بـarNum في طبقة العرض.
// الأجزاء المتغيّرة (الأعداد، أسماء البرامج/الحلقات، أرقام السور/الآيات) تُركَّب في الصفحة.

export const circlesAr = {
  // مسارات التنقّل (crumbs) — مشتركةٌ بين الصفحات
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  crumbCircles: "الحلقات",
  crumbNew: "جديدة",
  crumbMap: "الخريطة",

  // رسائل الخطأ/الصلاحية
  errForbidden: "لا صلاحية — هذه الشاشة للمدير.",
  errLoadCircles: "تعذّر جلب الحلقات.",
  errChangeProgram: "تعذّر تغيير البرنامج الافتراضيّ.",
  errLoadPrograms: "تعذّر جلب البرامج.",
  errCreateCircle: "تعذّر إنشاء الحلقة.",
  errForbiddenMap: "لا صلاحية — لا تَرى إلا خريطة حلقتك.",
  errLoadMap: "تعذّر جلب الخريطة.",

  // شاشة قائمة الحلقات
  listTitle: "الحلقات",
  colName: "الاسم",
  colStudents: "الطلاب",
  colDefaultProgram: "البرنامج الافتراضيّ",
  colSlot: "الوقت",
  colGender: "الجنس",
  colLocation: "المكان",
  colTeacher: "المعلّم",
  colMap: "الخريطة",
  colActions: "إجراء",
  noTeacherMsg: "لا معلّم",
  assignTeacherBtn: "تعيين معلّم",
  weaknessMapLink: "خريطة الضعف",
  deleteBtn: "حذف",
  deleteConfirmBtn: "تأكيد الحذف",
  deleteCancelBtn: "إلغاء",
  editBtn: "تعديل",
  menuActionsLabel: "إجراءات الحلقة",
  menuTransferStudents: "نقل الطلاب",
  menuDisable: "تعطيل",
  studentCountSingular: "طالب",
  studentCountDual: "طالبان",
  studentCountPlural: "طلاباً",
  teacherPrefix: "المعلّم",
  editTitle: "تعديل الحلقة",
  saveBtn: "حفظ التعديلات",
  errUpdateCircle: "تعذّر تعديل الحلقة.",
  errLoadCircle: "تعذّر جلب بيانات الحلقة.",
  crumbEdit: "تعديل",
  newBtn: "+ جديد",
  emptyTitle: "لا حلقات بعد",
  emptyDescription: "أنشئ الأولى بزرّ «+ جديد».",

  // أوقات الصلاة (تسميات عرضٍ لرموز الخادم)
  slotAsr: "العصر",
  slotMaghrib: "المغرب",
  slotIsha: "العشاء",

  // الجنس (تسميات عرض)
  genderMale: "بنون",
  genderFemale: "بنات",

  // بحث وتصفية القائمة
  searchPlaceholder: "ابحث بالاسم…",
  filterAllSlots: "كل الأوقات",
  filterAllGenders: "كل الجنسين",

  // شاشة إضافة حلقة
  newTitle: "حلقة جديدة",
  fieldName: "الاسم",
  fieldProgram: "البرنامج",
  fieldSlot: "الوقت",
  fieldGender: "الجنس",
  fieldLocation: "المكان (اختياري)",
  fieldTeacher: "المعلّم (اختياري)",
  teacherPlaceholder: "— بلا معلّم —",
  noTeachers: "لا معلّمين مسجَّلين.",
  errLoadTeachers: "تعذّر جلب المعلّمين.",
  selectPlaceholder: "اختر…",
  savingBtn: "جارٍ…",
  createBtn: "إنشاء",
  cancelBtn: "إلغاء",

  // شاشة خريطة الضعف
  mapTitle: "خريطة ضعف الحلقة",
  studentSingular: "طالب",
  studentDual: "طالبان",
  studentPlural: "طلاب",
  mapEmptyTitle: "لا مواضع تعثّرٍ جماعيّ بعد",
  mapEmptyDescription: "تظهر الخريطة حين يتعثّر طلابٌ في آياتٍ بعينها خلال الحصاد.",
  mapHintLine1: "آيةٌ يتعثّر فيها عدّةٌ من طلابك = خللٌ في التلقين لا في الطلاب — علّمها الحلقةَ جماعةً.",
  mapHintLine2: "كلّما اشتدّ البرونزيّ كثُر المتعثّرون فيها.",
  mostStumbled: "أكثر المواضع تعثّرًا",
  surahWord: "سورة",
  ayahWord: "آية",
  stumbledIn: "تعثّر فيها",
  facesHeading: "الأوجه",
  faceOfPage: "وجه ص",
  positionWord: "موضعًا",
} as const;

/** مفاتيح قاموس شاشات الحلقات (للتحقّق الثابت عند الاستدعاء). */
export type CirclesKey = keyof typeof circlesAr;

/** يُرجع النصّ العربيّ لمفتاحٍ من قاموس شاشات الحلقات. */
export function tCircles(key: CirclesKey): string {
  return circlesAr[key];
}
