// قاموس نصوص المُدَّكِر (العربيّة) — المصدر الوحيد لكل نصٍّ يظهر للمستخدم في البرنامج.
// يُستدعى بمفتاحٍ عبر tMuddakir، تمهيداً لإضافة الإنجليزيّة والروسيّة لاحقاً (قواميس موازية
// بالمفاتيح نفسها). المصطلحات مُلزَمةٌ بـ§٠٫٥: الحافظ/المشرف/المختبِر/المدير — لا «طالب» ولا «عريف».
// لا تُكتب الأرقام هنا؛ العرض الرقميّ بـarNum في طبقة العرض.

import { arNum } from "@/lib/format";

export const muddakirAr = {
  // اسم البرنامج والأدوار (§٢)
  programName: "مُدَّكِر",
  roleHafiz: "الحافظ",
  roleSupervisor: "المشرف",
  roleExaminer: "المختبِر",
  roleManager: "المدير",

  // طاقم المدّكر في نافذة الأدوار (و١) — التخزين في MuddakirStaff لا في Role العامّ
  rolesWinSection: "مدّكر",
  rolesWinManager: "مدير برنامج مدّكر",
  rolesWinAdmin: "إداري مدّكر",
  rolesWinSupervisor: "مشرف مدّكر",
  rolesWinExaminer: "مختبِر مدّكر",
  rolesWinNoPerm: "التعيين لمدير المنصّة أو مدير البرنامج",
  rolesWinSentForApproval: "أُرسل للاعتماد — بانتظار اعتماد مدير البرنامج",
  rolesWinExclusive: "موظّف مدّكر لا يحمل أدواراً أخرى",
  rolesWinNone: "لا شيء",
  rolesWinExcessWarn: "أزل الزائد — موظّف مدّكر لا يحمل أدواراً أخرى",

  // المرحلة (§١)
  stage: "المرحلة",
  stageExamPass: "اجتياز",
  stageExamFail: "عدم اجتياز",
  graduation: "التخرّج",

  // أركان اليوم بترتيبها في الشاشة (§٣)
  pillarYesterday: "تكرار الأمس",
  pillarNew: "الجديد",
  pillarRibat: "الربط",
  pillarReview: "المراجعة",
  pillarErrors: "علاج الأخطاء",
  pillarComplete: "الإتمام",

  // حالات الوجه (§٤٫٢)
  faceNew: "جديد",
  faceInRibat: "في الربط",
  faceHeard: "مسموع",
  faceInReview: "في المراجعة",
  faceWeak: "ضعيف",

  // حالات اليوم (§٥)
  dayOpen: "مفتوح",
  dayComplete: "مُتمّ",
  dayPendingMakeup: "بانتظار القضاء",
  dayMadeUp: "مقضيّ",
  dayShortfall: "تقصير",
  dayExcused: "معذور",

  // أسباب العذر (§٥)
  excuseIllness: "مرض",
  excuseTravel: "سفر",
  excuseExams: "اختبارات",

  // مصادر الخطأ (§٤٫٤)
  errorSourceRibat: "الربط",
  errorSourceReview: "المراجعة",
  errorSourceSupervisor: "المشرف",

  // اللقاء الأسبوعيّ ونمط اللقاء (§٦)
  meeting: "اللقاء الأسبوعيّ",
  deliveryInPerson: "حضوريّ",
  deliveryRemote: "عن بُعد",

  // شاشات العناوين
  hafizTitle: "تطبيق مُدَّكِر",

  // شاشة الإدارة (المرحلة ٣)
  adminTitle: "إدارة مُدَّكِر",
  colHafiz: "الحافظ",
  colStage: "المرحلة",
  colSupervisor: "المشرف",
  colDelivery: "نمط اللقاء",
  enroll: "إلحاق",
  enrollHafiz: "إلحاق حافظ",
  assign: "إسناد",
  reassign: "إعادة إسناد",
  selectHafiz: "اختر حافظًا",
  selectSupervisor: "اختر مشرفًا",
  noSupervisor: "بلا مشرف",
  supervisorFull: "ممتلئ",
  myHafiz: "حفّاظي",
  readOnlyView: "عرضٌ للقراءة فقط",
  noHafizYet: "لا حفّاظ بعد.",
  noSupervisors: "لا مشرفون متاحون.",
  noEnrollable: "لا حفّاظ متاحون للإلحاق.",
  loadWord: "من", // لِـ«٢ من ٤»

  // شاشة الحافظ (المرحلة ٥)
  juzRange: "الأجزاء",
  face: "الوجه",
  track: "المسار",
  online: "متّصل",
  offlineSaved: "بلا إنترنت — محفوظ على جهازك",
  syncing: "جارٍ الإرسال…",
  meetingReminder: "تذكير: لقاء الأربعاء",
  facesToReadWord: "وجهًا ستقرؤها على مشرفك",
  makeupTitle: "قضاء الأمس",
  makeupDeadline: "مهلةٌ حتى منتصف الليل",
  stepListen: "السماع (موصى به)",
  stepMemorize: "الحفظ",
  stepRecord: "التسجيل (اختياريّ)",
  erred: "أخطأت",
  undo: "تراجع",
  repErrorsLabel: "أخطاء التكرار",
  repsOf: "من", // «١٢ من ٣٠»
  rangeLabel: "النطاق",
  recordErrorPos: "سجّل موضع خطأ",
  pageWord: "الصفحة",
  lineWord: "السطر",
  todaySlice: "شريحة اليوم",
  done: "تمّ",
  markDone: "إتمام",
  completeDay: "إتمام اليوم",
  dayCompleted: "اكتمل اليوم ✓",
  excuseBtn: "تسجيل عذر",
  noNewToday: "لا حفظ جديد اليوم",
  reviewOnlyNote: "وضع المراجعة: لا حفظ جديد",
  save: "حفظ",
  cancel: "إلغاء",
  // الآية الرابطة (§٤٫١)
  hifzPortion: "حصّة الحفظ",
  linkingAyah: "الآية الرابطة",
  linkingAyahNote: "تُحفظ كاملةً ذيلاً للوجه، ويُكرَّر معها العدّاد.",

  // تغيير المسار — طرف الحافظ (§٤٫١، المرحلة ٦)
  trackChangeTitle: "تغيير المسار",
  requestTrackChange: "اطلب تغيير المسار",
  trackRequestSent: "أُرسل الطلب — بانتظار إقرار المشرف",
  trackPendingNote: "مسارٌ مُقرٌّ يُطبَّق من",
  facesPerDay: "أوجه/يوم",

  // شاشة المشرف واللقاء الأسبوعيّ (المرحلة ٦)
  supervisorTitle: "اللقاء الأسبوعيّ",
  myHafizWord: "حفّاظي",
  openHafiz: "فتح",
  backToList: "رجوع للقائمة",
  indShortfall: "أيّام التقصير",
  indMakeup: "القضاء",
  indExcusesMonth: "أعذار الشهر",
  indRepErrors: "أخطاء التكرار",
  indWeakFaces: "الأوجه الضعيفة",
  indOpenTreatments: "مواضع العلاج",
  excuseLimitExceeded: "تجاوز حدّ الأعذار",
  weekOf: "أسبوع",
  facesToHearTitle: "أوجه الأسبوع للتسميع",
  noFacesToHear: "لا أوجه بانتظار التسميع",
  heardBtn: "سُمِع",
  heardLabel: "مسموعٌ هذا الأسبوع",
  weakWord: "ضعيف",
  confirmWeekBtn: "تأكيد انتظام الأسبوع",
  weekConfirmed: "الأسبوع مؤكّد ✓",
  reverseWeekBtn: "تراجع عن التأكيد",
  approveTrackBtn: "إقرار تغيير المسار",
  trackRequestPending: "طلبٌ من الحافظ: المسار",
  reviewCycleTitle: "دورة المراجعة (أيّامًا)",
  openTreatmentsTitle: "مواضع العلاج المفتوحة",
  heardCountLabel: "عدد المسموع",

  // ختام المرحلة والسرد والتخرّج (المرحلة ٧، §١/§٧)
  stageReady: "جاهزٌ لسرد المرحلة",
  awaitingFinal: "جاهزٌ للسرد الختاميّ",
  graduatedLabel: "متخرّج ✓",
  memorizedOf: "محفوظ",
  modeLabel: "الوضع",
  modeActive: "نشط",
  modeReviewOnly: "وقوفٌ (مراجعةٌ بلا جديد)",
  setReviewOnly: "إيقافٌ عند المرحلة",
  setActive: "استئناف الحفظ",
  examinerTitle: "سرد مُدَّكِر",
  stageRecitationWord: "سرد المرحلة",
  finalRecitation: "السرد الختاميّ",
  noCandidates: "لا حفّاظ جاهزون للسرد",
  recordRecitation: "تسجيل نتيجة السرد",
  resultPassed: "اجتاز",
  resultFailed: "لم يجتز",
  errorsTitle: "مواضع الأخطاء",
  addErrorPos: "إضافة موضع",
  resultRecorded: "سُجّلت النتيجة",
  openExaminer: "سرد",

  // مرحلة التثبيت — شاشة الورد (§١٢)
  wardTitle: "ورد اليوم",
  permanentWardTitle: "الورد الدائم",
  wardDegree: "الدرجة",
  wardKhatma: "الختمة",
  wardJuzPerDay: "جزء/يوم",
  wardJuzRange: "الأجزاء",
  wardCumulative: "ختماتك",
  completeWard: "إتمام الورد",
  wardDone: "تمّ ✓",
  wardMissed: "فائتُ الأمس",
  wardNone: "لا ورد اليوم",
  finishedLadderNote: "أتممتَ درجات التثبيت — بانتظار السرد الختاميّ",
  surprisePositions: "مواضع مفاجئة (للمشرف)",
  raiseDegreeBtn: "رفعٌ مبكّرٌ للدرجة التالية",
  tathbitFinalRecitation: "السرد الختاميّ للتثبيت",
  tathbitAwaitingApproval: "بانتظار اعتماد المشرف",
  approveTathbitBtn: "اعتماد وإصدار شهادة التثبيت",

  // أدوار البرنامج وسير الطلبات (§٢، و١–و٤)
  roleAdmin: "الإداريّ",
  roleManagerProgram: "مدير البرنامج",
  staffManager: "مدير البرنامج",
  staffAdmin: "الإداريّ",
  staffSupervisor: "مشرف",
  staffExaminer: "مختبِر",

  // شاشة الطلبات (صندوق المدير / طلباتي)
  requestsTitle: "طلبات مُدَّكِر",
  pendingInbox: "طلباتٌ بانتظار البتّ",
  myRequests: "طلباتي",
  noPendingRequests: "لا طلبات معلّقة.",
  noMyRequests: "لا طلبات لك.",
  reqType: "النوع",
  reqRequestedBy: "مُقدِّمه",
  reqStatus: "الحالة",
  reqReason: "السبب",
  reqDecision: "القرار",
  approveBtn: "موافقة",
  rejectBtn: "رفض",
  cancelReqBtn: "إلغاء",
  rejectReasonPlaceholder: "سبب الرفض (مطلوب)",
  decisionReasonLabel: "سبب القرار",
  reqApproved: "موافَقٌ عليه",
  reqRejected: "مرفوض",
  reqPending: "معلّق",
  reqCancelled: "ملغًى",
  reqExecuted: "نُفِّذ",
  reqCreatedAsPending: "أُنشئ الطلب — بانتظار بتّ المدير",
  reqDecided: "بُتَّ الطلب",
  reqCancelledMsg: "أُلغي الطلب",
  typeEnroll: "إلحاق حافظ",
  typeAssignSupervisor: "إسناد مشرف",
  typeSetMode: "تغيير الوضع",
  typeSetSetting: "ضبط إعداد",
  typeSetLadder: "تعديل سلّم التثبيت",
  typeSetPointItem: "بند نقاط",

  // شاشة الطاقم (تعيين مدير/إداريّ/مشرف/مختبِر)
  staffTitle: "طاقم مُدَّكِر",
  staffCurrent: "الطاقم الحاليّ",
  staffAssign: "تعيين",
  staffEnd: "إنهاء",
  staffRole: "الدور",
  staffMember: "العضو",
  staffSelectUser: "اختر مستخدمًا",
  staffSelectRole: "اختر دورًا",
  staffAssigned: "عُيِّن",
  staffEnded: "أُنهي الإسناد",
  staffNone: "لا طاقم بعد.",
  halfQuranSuggestion: "مقترحون (أتمّوا نصف القرآن فأكثر)",
  halfQuranHint: "يُقترح لإسناد الإشراف من أتمّ نصف القرآن فأكثر (§٢).",
  managerOnlyNote: "تعيين «مدير البرنامج» لمدير المنصّة وحده.",

  // شاشة إعدادات التثبيت (السلّم والإعدادات وبنود النقاط وسجلّ الرفع)
  tathbitAdminTitle: "إعدادات التثبيت",
  ladderTitle: "سلّم التثبيت",
  ladderDegree: "الدرجة",
  ladderDailyJuz: "جزء/يوم",
  ladderKhatmaDays: "أيّام الختمة",
  ladderKhatmaCount: "عدد الختمات",
  ladderActive: "مفعّلة",
  settingsTitle: "الإعدادات",
  settingKey: "المفتاح",
  settingValue: "القيمة",
  pointItemsTitle: "بنود نقاط مُدَّكِر",
  pointItemName: "البند",
  pointItemValue: "النقاط",
  pointItemEvent: "الحدث",
  pointItemActive: "مفعّل",
  addPointItem: "إضافة بند",
  raisesTitle: "سجلّ الرفع المبكّر",
  raiseStudent: "الحافظ",
  raiseFromTo: "من ← إلى",
  raiseAtKhatma: "عند الختمة",
  raiseBy: "بيد",
  raiseWhen: "التاريخ",
  saved: "حُفِظ",
  savedAsRequest: "أُرسل كطلبٍ للمدير",
  noRaises: "لا رفعٌ مبكّرٌ بعد.",

  // أحداث نقاط المُدَّكِر (AUTO)
  evtDayComplete: "إتمام يومٍ",
  evtFaceHeard: "تسميع وجه",
  evtStageComplete: "إتمام مرحلة",
  evtShortfall: "تقصير",

  // نصوص مشتركة بين الشاشات (دخول/تحميل/أخطاء) وفتات التنقّل (PR-1c)
  login: "دخول",
  loading: "…جارٍ التحميل",
  loadFailed: "تعذّر التحميل.",
  retry: "إعادة",
  genericError: "تعذّر.",
  needLogin: "تحتاج دخولًا.",
  crumbHome: "الرئيسة",
  crumbAdmin: "الإدارة",
  hafizOnlyNote: "هذه الشاشة للحافظ الملتحق بمُدَّكِر.",
  repAria: "تكرار",

  // مفاتيح مركز إعداد مُدَّكِر — الجزء الثاني (track + تعيين المشرف/المختبِر + تعطيل)
  track1: "١ وجه/يوم",
  track2: "وجهان/يوم",
  track3: "٣ أوجه/يوم",
  enrollStartStage: "المرحلة الابتدائيّة",
  enrollStartPage: "الصفحة الابتدائيّة",
  enrollStartPageHint: "الصفحة التي سيبدأ منها الحافظ (ما قبلها محفوظٌ ومدخلٌ في الربط/المراجعة)",
  enrollLegacyCerts: "شهادات المراحل السابقة",
  enrollLegacyCertsHint: "المراحل التي أتمّها الحافظ قبل المُدّكِر (تُسجَّل «مُعتمدة سابقاً»)",
  positionLocked: "موضع البداية مقفل",
  positionLockedHint: "بعد اليوم الأوّل — طلب تعديلٍ يُرسَل للمدير",
  importTitle: "استيراد حفّاظ من Excel",
  importDownloadTemplate: "تنزيل القالب",
  importUpload: "رفع الملف",
  importPreview: "معاينة النتائج",
  importSaved: "صفٌّ محفوظٌ",
  importSkipped: "صفٌّ مرفوضٌ",
  importReason: "السبب",
  importRow: "الصف",
  importNoFile: "اختر ملف Excel",
  importRunning: "جارٍ الاستيراد…",
  importDone: "اكتمل الاستيراد",
  importLink: "استيراد حفّاظ",
  enrollSupervisor: "المشرف عند الإلحاق (اختياريّ)",
  noSupervisorCandidates: "لا مرشّحون للإشراف (أقلّ من نصف القرآن).",
  assignSupervisorBtn: "تعيين مشرف",
  assignExaminerBtn: "تعيين مختبِر",
  supervisorAssigned: "عُيِّن المشرف",
  examinerAssigned: "عُيِّن المختبِر",
  overviewStageDist: "توزيع المراحل",
  overviewNoSuperTitle: "بلا مشرف",
  overviewAssignLink: "إسناد ←",

  // نقل المشرف وإلحاق من طلب
  transferSupervisor: "نقل",
  transferConfirm: "تأكيد النقل",
  openEnrollForm: "فتح نموذج الإلحاق",

  // تسميات إعدادات §٩ (للعرض في الواجهة)
  settingStageJuzCount:          "أجزاء المرحلة",
  settingNewReps:                "تكرار الجديد",
  settingFirstCleanReps:         "التكرارات الأولى أن تسلم",
  settingYesterdayReps:          "تكرار الأمس",
  settingRibatWindowDays:        "نافذة الربط (أيّام)",
  settingReviewCycleDays:        "دورة المراجعة (أيّام)",
  settingTreatmentLineReps:      "تكرار سطرَي العلاج",
  settingTreatmentCleanSessions: "جلسات العلاج السليمة",
  settingMaxHafizPerSupervisor:  "أقصى حفّاظ للمشرف",
  settingMeetingDay:             "يوم اللقاء",
  settingWeakFaceThreshold:      "عتبة الوجه الضعيف",
  settingMonthlyExcuseLimit:     "حدّ الأعذار الشهريّ",
  settingWeeklySurpriseJuz:      "أجزاء المفاجأة الأسبوعيّة",
  settingPermanentWardJuz:       "أجزاء الورد الدائم",
  settingTracks:                 "المسارات المتاحة",
  settingNotSet:                 "غير مضبوط (يُستعمل الافتراضيّ)",
  settingDayAhad:                "الأحد",
  settingDayIthnayn:             "الاثنين",
  settingDayThalatha:            "الثلاثاء",
  settingDayArba:                "الأربعاء",
  settingDayKhamis:              "الخميس",
  settingDayJumua:               "الجمعة",
  settingDaySabt:                "السبت",

  // §١٣ — مُعين التسميع Tilawa (تجريبيّ)
  tilawaLoading:          "جارٍ التحميل…",
  tilawaTitle:            "مُعين التسميع Tilawa",
  tilawaDesc:             "أداة تجريبيّة (§١٣) — تتابع التلاوة كلمةً كلمةً وتنبّه على الناقص والزائد والمختلف. الصوت لا يغادر الجهاز ولا يُرسل لأيّ خادم.",
  tilawaReadOnly:         "صلاحية القراءة فقط.",
  tilawaSettingsTitle:    "إعدادات البرنامج",
  tilawaStatusLabel:      "حالة الأداة:",
  tilawaModelSizeLabel:   "حجم النموذج:",
  tilawaDownloadTitle:    "تنزيل النموذج",
  tilawaDownloadHint:     "يُنزَّل النموذج مرّةً واحدة ويُخزَّن في Cache API ليعمل بلا إنترنت (§٨). الحجم ~",
  tilawaModelReady:       "✓ النموذج جاهز ويعمل بلا إنترنت.",
  tilawaAttributionTitle: "حقوق الملكيّة",
  tilawaModelFull:        "كامل (68 م.ب)",
  tilawaModelLite:        "خفيف (25 م.ب)",
  tilawaSettingsLink:     "إعدادات وتنزيل النموذج ←",
  tathbitTilawaDesc:      "أداة تجريبيّة تتابع التلاوة على الجهاز (§١٣).",

  // §١٣ — ودجة عدّاد التسميع (شاشة الحافظ اليوميّة، PR2)
  tilawaStartBtn:         "▶ ابدأ التسميع",
  tilawaRecording:        "جارٍ التسميع…",
  tilawaStopBtn:          "⏹ إيقاف",
  tilawaProposalClean:    "تلاوة كاملة — تأكيد +١؟",
  tilawaProposalError:    "خطأ مؤكَّد — تأكيد «أخطأت»؟",
  tilawaConfirm:          "تأكيد",
  tilawaDiscard:          "تجاهُل",
  tilawaStartError:       "فشل بدء التسميع — تحقّق من الإذن والاتصال.",

  // §١٣ — مُحدِّد الخطأ للربط والمراجعة (PR3)
  tilawaLocatorErrorLabel: "⚠ خطأ مؤكَّد",
  tilawaLocatorRecord:     "تسجيل في قائمة الأخطاء",
  tilawaLocatorNoErrors:   "لا أخطاء مؤكَّدة",
} as const;

/** مفاتيح قاموس المُدَّكِر (للتحقّق الثابت عند الاستدعاء). */
export type MuddakirKey = keyof typeof muddakirAr;

/** يُرجع النصّ العربيّ لمفتاحٍ من قاموس المُدَّكِر. */
export function tMuddakir(key: MuddakirKey): string {
  return muddakirAr[key];
}

/** تسمية مرحلةٍ بالأرقام الهنديّة: stageLabel(1) → «المرحلة ١». */
export function stageLabel(stage: number): string {
  return `${tMuddakir("stage")} ${arNum(stage)}`;
}

/** حِمل المشرف بالأرقام الهنديّة: supervisorLoadLabel(2, 4) → «٢ من ٤». */
export function supervisorLoadLabel(load: number, max: number): string {
  return `${arNum(load)} ${tMuddakir("loadWord")} ${arNum(max)}`;
}
