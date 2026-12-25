// قاموس نصوص التلعيب (العربيّة) — المصدر الوحيد لكلّ نصٍّ يظهر للطالب (GAMIFICATION_RULES.md §٨).
// الأرقام تُعرض إنجليزيّةً في طبقة العرض (arNum). رسائل التحفيز قوالبُ بمتغيّرات {…} يعدّلها المدير (ل٦).

export const gamificationAr = {
  journeyTitle: "رحلتي",
  journeySummary: "رحلتي والأوسمة",

  // الأوسمة
  badgeJustAwarded: "وسامٌ جديد! 🎉",

  // الخريطة
  comingSoon: "قيد الإعداد",

  // أسماء البرامج (للعناوين)
  programMUDDAKIR: "مُدَّكِر",
  programMARAQI: "مراقي",
  programQAIDAH_MADANIYYAH: "القاعدة المدنية",
  programWEEKLY: "البرنامج الأسبوعيّ",

  // رسائل التحفيز (قوالبُ بمتغيّرات — يعدّلها المدير، §٦)
  motiveStreakAtRisk: "سلسلتك {days} — أتمّ اليوم لئلّا تنقطع 🔥",
  motiveBadgeNear: "بقي {remaining} لوسام «{badge}» 🏅",
  motiveStationProgress: "أنجزتَ {done} من {total} في {station} — واصِل ✨",
  motiveFirstStep: "أتمّ يومك الأوّل لتبدأ سلسلتك 🌱",

  // حالات صفحة رحلتي (me/journey/page.tsx)
  journeyLoading: "…جارٍ التحميل",
  journeyNotStudent: "هذه الصفحة للطالب.",
  journeyErrLoad: "تعذّر التحميل.",
  journeyRetry: "إعادة",
  journeyNeedLogin: "تحتاج دخولًا.",
  journeyLogin: "دخول",

  // شاشة الرحلة (Journey.tsx)
  pointsChip: "{n} نقطة",
  reports: "التقارير",
  nextBadge: "الوسام القادم",
  ofTotal: "{done} من {total}",
  todayTasks: "مهمتي اليوم",
  noTasks: "لا مهمة عليك اليوم.",
  myBadges: "أوسمتي",
  stageEnd: "ختم المرحلة",
  stationN: "المحطة {n}",
  station_DONE: "منجزة",
  station_CURRENT: "أنت هنا",
  station_LOCKED: "مقفلة",
  chestN: "كنز المحطة {n}",
  chestLast: "كنز ختم المرحلة",
  chestOpen: "✓ فتحته بإتمام المحطة {n}.",
  chestLocked: "يُفتح بإتمام المحطة {n}.",
  mapBefore: "المحطات السابقة",
  mapAfter: "المحطات التالية",
  mapPart: "الجزء {n} من {total}",
  facesOne: "الوجه {a}",
  facesRange: "الأوجه {a}–{b}",
  didHIFZ: "حفظت",
  doHIFZ: "احفظ",
  didTARSEEKH: "رسّخت",
  doTARSEEKH: "رسّخ",
  didMURAJAAH: "راجعت",
  doMURAJAAH: "راجِع",
  didRIBAT: "ربطت",
  doRIBAT: "اربط",
  didLESSON: "أتقنت الدرس",
  doLESSON: "درس اليوم",
  didWARD: "أتممت وردك",
  doWARD: "وردك",
  welcome: "أهلاً بك يا {name}",
  welcomeText: "رحلتك تبدأ من المحطة الأولى. احفظ درسك الأول، فتضيء لك المحطة التي بعدها.",
  wellDone: "أحسنت يا {name}",
  toChest: "أنت في المحطة {n}. بقي لك {left}، ثم تفتح الكنز.",
  youAreHere: "أنت هنا. أتقن ما فيها لتنال نجومها وتتقدّم.",
  lockedUntil: "مقفلة 🔒 تُفتح بعد إتمام المحطة {n}.",
  stars3: "أتقنت كل ما فيها من أول مرة.",
  stars2: "أتقنت أكثرها من أول مرة.",
  stars1: "أتممتها. راجعها ليثبت حفظك.",
  starsNone: "اجتزتها.",
  badgeGot: "✓ نلت هذا الوسام.",
  badgeNotYet: "لم تنله بعد.",
  childrenJourney: "رحلة الأبناء",
  pickChild: "اختر الابن",
  noChildren: "لا أبناء مرتبطون بحسابك.",
  hafizJourneyHidden: "رحلة الابن في برنامج المُدَّكِر تظهر له ولمشرفه.",

  // شاشة المدير (ل٦)
  adminTitle: "التلعيب",
  notActive: "معطّل",
  adminBadges: "الأوسمة",
  adminTemplates: "رسائل التحفيز",
  colBadge: "الوسام",
  colCondition: "الشرط",
  colThreshold: "العتبة",
  colActive: "مفعّل",
  colText: "النصّ",
  saveBtn: "حفظ",
  savedMsg: "حُفِظ",
  enableBtn: "تفعيل",
  disableBtn: "تعطيل",
  varsHint: "كلمات تتبدّل تلقائياً",

  // قائمة الطلاب
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  settings: "الإعدادات",
  back: "رجوع",
  search: "ابحث باسم الطالب",
  circle: "الحلقة",
  allCircles: "كل الحلقات",
  studentsCount: "عدد الطلاب: {n}",
  noMatch: "لا نتائج لهذا البحث.",
  noStudents: "لا طلاب لك هنا.",
  noStage: "بلا مرحلة",
  stSTAGE: "المرحلة {n}",
  stDEGREE: "التثبيت · الدرجة {n}",
  stPERMANENT: "الورد الدائم",
  stDONE: "أتمّ القاعدة",
  failed: "تعذّر الحفظ.",
  kSTREAK_AT_RISK: "تنبيه السلسلة",
  kFIRST_STEP: "الخطوة الأولى",
  kBADGE_NEAR: "وسامٌ قريب",
  kSTATION_PROGRESS: "التقدّم في المرحلة",
  vdays: "الأيام",
  vremaining: "الباقي",
  vbadge: "الوسام",
  vdone: "المنجز",
  vtotal: "الكل",
  vstation: "المرحلة",
} as const;

export type GamificationKey = keyof typeof gamificationAr;

export function tGami(key: GamificationKey): string {
  return gamificationAr[key];
}

/** يملأ قالباً بمتغيّراته: fill("بقي {n}", {n:"٣"}) → «بقي ٣». */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

const PROGRAM_KEYS: Record<string, GamificationKey> = {
  MUDDAKIR: "programMUDDAKIR",
  MARAQI: "programMARAQI",
  QAIDAH_MADANIYYAH: "programQAIDAH_MADANIYYAH",
  WEEKLY: "programWEEKLY",
};

/** اسم البرنامج العربيّ من مفتاحه. */
export function programName(programKey: string): string {
  const k = PROGRAM_KEYS[programKey];
  return k ? gamificationAr[k] : programKey;
}
