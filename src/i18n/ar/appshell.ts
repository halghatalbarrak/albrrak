// قاموس نصوص مكوّن AppShell + CommandPalette (العربيّة). يُستدعى عبر tAppshell.

export const appshellAr = {
  brandLine1: "حلقات الشيخ",
  brandLine2: "محمد البراك",
  search: "بحث ",
  noResults: "لا نتائج.",
  searchHint: "اكتب حرفين فأكثر. جرّب: اسم طالب، أو «حزب ٦٠»، أو «١١٤:١».",
  ctxCircles: "الحلقات",
  ctxMuddakir: "مُدَّكِر",
  openMenu: "فتح القائمة",
  actions: "إجراءات",
  close: "إغلاق",
  account: "الحساب",
} as const;

export type AppshellKey = keyof typeof appshellAr;

export function tAppshell(key: AppshellKey): string {
  return appshellAr[key];
}
