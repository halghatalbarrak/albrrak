// نصوص القوائم (§١٠).
export const listsAr = {
  title: "القوائم",
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  intro: "أضف قيمةً أو عطّلها. لا حذف، فقد تكون مستعملةً في بيانات طلاب.",
  noPermission: "هذه الشاشة للإدارة.",
  loadFailed: "لم تُحمَّل القوائم.",
  retry: "أعد المحاولة",
  failed: "لم يُنفَّذ. أعد المحاولة.",
  idType: "نوع الهوية",
  nationality: "الجنسية",
  familyStatus: "الحالة الأسرية",
  schoolStage: "المرحلة الدراسية",
  entityType: "نوع الجهة",
  guardianRelation: "صفة القرابة",
  newValue: "قيمة جديدة…",
  add: "إضافة",
  disable: "تعطيل",
  enable: "تفعيل",
  off: "معطَّلة",
  empty: "لا قيم بعد.",
  pending: "نوع الهوية والحالة الأسرية ونوع الجهة تظهر هنا بعد تشغيل ترحيل بيانات الطالب.",
} as const;

export type ListsKey = keyof typeof listsAr;
