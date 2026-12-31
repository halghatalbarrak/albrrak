// قاموس نصوص مكوّن AppShell + CommandPalette (العربيّة). يُستدعى عبر tAppshell.

export const appshellAr = {
  brand: "حلقات الشيخ محمد البراك",
  brandLine1: "حلقات الشيخ",
  brandLine2: "محمد البراك",
  tabPending: "بانتظار القرار",
  search: "بحث ",
  noResults: "لا نتائج.",
  searchHint: "اكتب حرفين فأكثر. جرّب: اسم طالب، أو «حزب 60»، أو «114:1».",
  openMenu: "فتح القائمة",
  actions: "إجراءات",
  close: "إغلاق",
  account: "الحساب",
  signOut: "الخروج",
  dateOrder: "يوم / شهر / سنة",
  baydar: "سوق البيدر",
  myRoles: "صفحات أدوارك",
  home_admin: "الإدارة",
  home_circle: "حلقتي",
  home_muddakir: "مُدَّكِر",
  home_reciter: "اختبارات الحصاد",
  home_exam: "السرد",
  home_donor: "أثر عطائك",
  home_seller: "البيدر",
  home_hafiz: "يومي",
  home_listener: "التسميع",
  home_guardian: "أبنائي",
  home_student: "صفحتي",
  modes: "وضع الإدارة",
  mode_circles: "الحلقات",
  mode_muddakir: "مُدَّكِر",
} as const;

export type AppshellKey = keyof typeof appshellAr;

export function tAppshell(key: AppshellKey): string {
  return appshellAr[key];
}
