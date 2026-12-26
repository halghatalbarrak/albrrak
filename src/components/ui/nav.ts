// أقسام الشريط الجانبيّ حسب الدور — بنية إعادة التصميم ٢٠٢٦ (§١٣/٢٦/٣٧/٣٨).
// لكل مدخل تبويبات تظهر أعلى الصفحة. الصلاحيّات في الخادم لا تُمسّ — هذا تنقّلٌ فقط.
// قاعدة: لا رابط لصفحةٍ غير موجودة (يحرسه nav.test.ts). الصفحة الجديدة تُضاف هنا مع إنشائها.

import type { NavKey } from "@/i18n/ar/nav";
import { navText } from "@/i18n/shell";
import { ADMIN_HOME, MUDDAKIR_HOME, isAdminHome } from "@/lib/home-for";
import type { AdminMode } from "@/lib/admin-mode";
import type { Locale } from "@/lib/locale";

export interface NavTab  { label: string; href: string }
export interface NavItem { label: string; href: string; tabs?: NavTab[] }
export interface NavSection { key: string; label: string; icon: string; items: NavItem[] }

const itemHrefs = (item: NavItem): string[] => [item.href, ...(item.tabs?.map((x) => x.href) ?? [])];
/** الرئيسيّتان تطابقان مسارهما وحده، وإلّا نشطت «الرئيسية» في كلّ صفحة إدارة. */
const EXACT = ["/", "/admin"];
const covers = (href: string, path: string): boolean => path === href || (!EXACT.includes(href) && path.startsWith(href + "/"));

/** أطول رابطٍ يطابق المسار: «/admin/students/import» يغلب «/admin/students». */
export function bestHref(hrefs: string[], path: string): string | null {
  return hrefs.filter((h) => covers(h, path)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** المدخل النشط وقسمه وتبويبه للمسار الحاليّ. */
export function findActiveItem(sections: NavSection[], path: string): { item: NavItem; section: NavSection; href: string } | null {
  const best = bestHref(sections.flatMap((s) => s.items.flatMap(itemHrefs)), path);
  if (!best) return null;
  for (const section of sections)
    for (const item of section.items)
      if (itemHrefs(item).includes(best)) return { item, section, href: best };
  return null;
}

export interface NavOptions {
  isHafiz?: boolean;
  /** مسمّع اليوم القرآنيّ. */
  isListener?: boolean;
  /** أله سجلّ طالب؟ «صفحتي» و«رحلتي» لصاحب السجلّ وحده. غير معروفٍ ⟵ يُحكم بالدور. */
  hasStudent?: boolean;
  locale?: Locale;
  /** معلّمٌ في حلقته حفّاظ: حضورهم وتقاريرهم في «مُدَّكِر». */
  teachesMuddakir?: boolean;
  /** وضع من له الجانبان: تظهر أقسامه وحده. غير مذكورٍ ⟵ لا يُحجب شيء. */
  mode?: AdminMode;
}

/** أقسام كلّ جانب؛ وما عداها (الإدارة والأسرة والبيدر…) مشترك. «الرئيسية» للحلقات، ومُدَّكِر رئيسيّته أوّل تبويباته. */
const SIDE: Record<AdminMode, string[]> = {
  circles: ["home", "operate", "follow", "motivate"],
  muddakir: ["muddakirAdmin", "muddakir", "muddakirCircle", "muddakirExam"],
};

/** أقسام الشريط بحسب الدور — اتّحاد الأدوار لا إقصاء. المجموعة الفارغة تُخفى. */
export function navSections(roles: string[], muddakirStaff: string[] = [], options?: NavOptions): NavSection[] {
  if (roles.length === 0 && muddakirStaff.length === 0 && !options?.isListener) return [];
  const locale = options?.locale ?? "ar";
  const L = (k: NavKey): string => navText(locale, k);
  const tab = (k: NavKey, href: string): NavTab => ({ label: L(k), href });
  /** مدخلٌ بتبويباته: يفتح أوّل تبويبٍ مسموح. */
  const group = (k: NavKey, tabs: NavTab[]): NavItem[] => (tabs.length ? [{ label: L(k), href: tabs[0].href, tabs }] : []);

  const has = (r: string) => roles.includes(r);
  const hasStaff = (r: string) => muddakirStaff.includes(r);
  const superAdmin = has("SUPER_ADMIN");
  const supervises = superAdmin || has("CIRCLE_MANAGER");
  const managesUsers = superAdmin || has("TECH_ADMIN");
  const teacher = has("TEACHER");
  const reciter = has("RECITER");
  const student = options?.hasStudent ?? has("STUDENT");

  const mode = options?.mode;
  const hidden = mode ? SIDE[mode === "circles" ? "muddakir" : "circles"] : [];

  const sections: NavSection[] = [];
  const push = (key: string, label: NavKey, icon: string, items: NavItem[]) => {
    if (items.length && !hidden.includes(key)) sections.push({ key, label: L(label), icon, items });
  };

  if (supervises || teacher || reciter || managesUsers) push("home", "grpHome", "home", [{ label: L("home"), href: isAdminHome(roles) ? ADMIN_HOME : "/" }]);

  // ── التشغيل ──
  if (teacher || supervises) {
    push("operate", "grpOperate", "grid", [
      { label: L("unified"), href: "/admin/unified" },
      ...group(supervises ? "circles" : "circlesMine", [
        tab("tabCircles", "/admin/circles"),
        tab("tabAttendance", "/admin/attendance"),
        tab("tabCirclePeriod", "/admin/attendance/period"),
        ...(supervises ? [tab("tabAttendanceLock", "/admin/attendance-lock")] : []),
        tab("tabArifs", "/admin/arifs"),
        tab("tabSubstitutes", "/admin/substitutes"),
      ]),
      ...(supervises ? group("students", [
        tab("tabStudentsList", "/admin/students"),
        tab("tabStudentsNew", "/admin/students/new"),
        tab("tabIntake", "/admin/applications"),
        tab("tabApprovals", "/admin/approvals"),
        tab("tabEnrollment", "/admin/enrollment"),
        tab("tabPlacement", "/admin/placement"),
        ...(superAdmin ? [tab("tabStudentsImport", "/admin/students/import")] : []),
      ]) : [{ label: L("tabPlacement"), href: "/admin/placement" }]),
    ]);
  }

  // ── المتابعة ──
  if (teacher || supervises || reciter) {
    push("follow", "grpFollow", "chart", [
      ...(teacher || supervises ? group("reports", [tab("tabJourney", "/admin/report"), tab("tabTodayCircles", "/admin/report/today"), tab("tabAnalytics", "/admin/analytics"), ...(supervises ? [] : [tab("tabStudentsJourney", "/admin/gamification")])]) : []),
      { label: L("hasad"), href: "/admin/hasad" },
      ...group("curricula", [tab("tabMaraqi", "/programs/maraqi"), tab("tabCivilBase", "/programs/civil-base")]),
    ]);
  }

  // ── التحفيز ──
  if (supervises) {
    push("motivate", "grpMotivate", "star", [
      ...group("pointsBadges", [tab("tabEconomy", "/admin/economy"), tab("tabGamification", "/admin/gamification")]),
      { label: L("eventsTrips"), href: "/admin/events" },
      { label: L("mosqueScreen"), href: "/admin/display" },
    ]);
  }

  // نظائر صفحات الحلقات لطلاب مُدَّكِر وحدهم.
  const hafizAttendance = [tab("tabAttendance", "/admin/muddakir/attendance"), tab("tabCirclePeriod", "/admin/muddakir/attendance/period"), tab("tabJourney", "/admin/muddakir/journey")];

  // ── مُدَّكِر ── (صفحاته القائمة تبويباتٌ إلى أن يعيد §٤٤ ترتيبها)
  if (supervises || hasStaff("MANAGER") || hasStaff("ADMIN")) {
    const full = supervises || hasStaff("MANAGER");
    push("muddakirAdmin", "grpMuddakir", "book", [
      ...group("muddakirAdmin", [
        tab("tabMuddakirOverview", MUDDAKIR_HOME),
        tab("tabMuddakirHafiz", "/admin/muddakir"),
        ...(full ? [tab("tabQuranDay", "/admin/muddakir/quran-day"), tab("tabQuranDayAbsence", "/admin/muddakir/absence"), tab("tabMuddakirListeners", "/admin/muddakir/listeners")] : []),
        ...(full && (mode === "muddakir" || !supervises) ? [tab("tabGamification", "/admin/gamification")] : []),
        ...(full ? [tab("tabMuddakirAddHafiz", "/admin/muddakir/add-hafiz"), tab("tabMuddakirImport", "/admin/muddakir/import")] : []),
        ...(hasStaff("MANAGER") && !supervises && !teacher ? [tab("tabPlacement", "/admin/muddakir/placement")] : []),
        ...(hasStaff("MANAGER") && !managesUsers ? [tab("tabLoginLinks", "/admin/login-links")] : []),
        ...(supervises ? [tab("tabMuddakirSupervisors", "/admin/muddakir/supervisors"), tab("tabMuddakirExaminers", "/admin/muddakir/examiners")] : []),
        ...(full ? [tab("tabMuddakirStaff", "/admin/muddakir/staff")] : []),
        tab(full ? "tabMuddakirRequests" : "muddakirMyRequests", "/admin/muddakir/requests"),
        tab("tabMuddakirSettings", "/admin/muddakir/tathbit"),
        ...(supervises ? [tab("tabMuddakirTilawa", "/admin/muddakir/tilawa")] : []),
      ]),
      ...(mode === "muddakir" && supervises ? group("tabMuddakirRecords", [
        tab("tabMuddakirRecords", "/admin/muddakir/students"), tab("tabPlacement", "/admin/muddakir/placement"), tab("tabApprovals", "/admin/muddakir/approvals"), ...hafizAttendance,
      ]) : []),
      ...(full ? [
        { label: L("tabMuddakirMeeting"), href: "/muddakir/supervisor" },
        { label: L("muddakirRecitation"), href: "/muddakir/recitation" },
      ] : []),
      ...(full && (hasStaff("MANAGER") && !supervises || mode === "muddakir") ? [{ label: L("eventsTrips"), href: "/admin/events" }] : []),
    ]);
  }
  if ((has("ARIF") || hasStaff("SUPERVISOR")) && !supervises) {
    push("muddakir", "grpMuddakir", "book", group("muddakirSupervisor", [
      tab("tabMuddakirSupervisorList", "/admin/muddakir"),
      tab("tabMuddakirMeeting", "/muddakir/supervisor"),
      ...(hasStaff("MANAGER") ? [] : [tab("tabQuranDay", "/admin/muddakir/quran-day")]),
      ...(hasStaff("MANAGER") ? [] : [tab("tabGamification", "/admin/gamification")]),
    ]));
  }
  if (options?.teachesMuddakir && mode === "muddakir" && !supervises) push("muddakirCircle", "grpMuddakir", "book", group("tabMuddakirRecords", [...hafizAttendance, ...(has("ARIF") || muddakirStaff.length ? [] : [tab("tabStudentsJourney", "/admin/gamification")])]));
  if ((reciter || hasStaff("EXAMINER")) && !supervises)
    push("muddakirExam", "grpMuddakirExam", "book", [{ label: L("muddakirRecitation"), href: "/muddakir/recitation" }]);
  if (options?.isHafiz) push("muddakirHafiz", "grpMuddakir", "book", [{ label: L("muddakirHafiz"), href: "/muddakir" }]);
  if (options?.isListener) push("quranDay", "grpQuranDay", "book", [{ label: L("listenerMine"), href: "/listener" }]);

  // ── الأسرة والطالب ──
  push("family", "grpFamily", "users", [
    ...(has("GUARDIAN") ? group("guardianFollow", [tab("tabGuardianChildren", "/guardian"), tab("tabGuardianJourney", "/guardian/journey"), tab("tabGuardianEvents", "/guardian/events"), tab("tabGuardianScreen", "/guardian/screen")]) : []),
    ...(student ? group("myJourney", [tab("myJourney", "/me/journey"), tab("myPage", "/me")]) : []),
    ...(student || has("GUARDIAN") ? [{ label: L("messages"), href: "/messages" }] : []),
  ]);
  // تقارير الأرقام: للإدارة قبل النشر، ولأهل الحلقات بعده.
  if (supervises || teacher || student || has("GUARDIAN") || options?.isHafiz || hasStaff("MANAGER")) push("programReports", "programReports", "chart", [{ label: L("programReports"), href: "/reports" }]);
  // البيدر لكلّ من يدخل: الطالب يجني، ووليّ الأمر يهدي، ومن سواهما يشاهد. والجني لأمين البيدر وحده.
  const pick = has("SELLER") ? [tab("tabSell", "/sell")] : [];
  push("bidder", "marketBidder", "gift", supervises
    ? group("marketBidder", [tab("tabMarketAdmin", "/admin/market"), tab("tabBidder", "/bidder"), ...pick])
    : [tab("tabBidder", "/bidder"), ...pick]);
  if (has("DONOR")) push("donors", "grpDonors", "heart", [{ label: L("donorDashboard"), href: "/admin/donor" }]);

  // ── الإدارة ── كلٌّ يرى ما تسمح به صلاحيّته في الخادم.
  push("adminSettings", "grpAdmin", "settings", group("adminSettings", [
    ...(managesUsers ? [tab("tabUsers", "/admin/users"), tab("tabLoginLinks", "/admin/login-links")] : []),
    ...(supervises ? [tab("tabLists", "/admin/lists"), tab("tabHolidays", "/admin/holidays"), ...(superAdmin ? [tab("tabBrandImages", "/admin/brand-images")] : []), tab("tabArchive", "/admin/trash")] : []),
  ]));

  return sections;
}
