// أقسام الشريط الجانبيّ حسب الدور — بنية إعادة التصميم ٢٠٢٦ (§١٣/٢٦/٣٧/٣٨).
// لكل مدخل تبويبات تظهر أعلى الصفحة. الصلاحيّات في الخادم لا تُمسّ — هذا تنقّلٌ فقط.

import { navAr as L } from "@/i18n/ar/nav";

export interface NavTab  { label: string; href: string }
export interface NavItem { label: string; href: string; tabs?: NavTab[] }
export interface NavSection { key: string; label: string; icon: string; items: NavItem[] }

// ── خريطة الروابط → المداخل (لتحديد المدخل النشط من href الصفحة الحاليّة) ──
function allHrefs(item: NavItem): string[] {
  return [item.href, ...(item.tabs?.map((t) => t.href) ?? [])];
}

/** يُرجع المدخل النشط (وتبويباته) بناءً على المسار الحاليّ. */
export function findActiveItem(sections: NavSection[], pathname: string): { item: NavItem; section: NavSection } | null {
  for (const s of sections) {
    for (const it of s.items) {
      // مطابقة تامّة أو بداية المسار (للصفحات الفرعيّة)
      if (allHrefs(it).some((h) => pathname === h || (h !== "/" && pathname.startsWith(h + "/")))) {
        return { item: it, section: s };
      }
    }
  }
  return null;
}

/**
 * أقسام الشريط الجانبيّ بحسب الدور — بنية إعادة التصميم (§١٣):
 * أقسام قابلة للطيّ، لكل مدخل تبويبات أعلى الصفحة.
 */
export function navSections(roles: string[], muddakirStaff: string[] = [], options?: { isHafiz?: boolean }): NavSection[] {
  const hasStaff = (r: string) => muddakirStaff.includes(r);
  if (roles.length === 0 && muddakirStaff.length === 0) return [];
  const has = (r: string) => roles.includes(r);
  const supervises = has("SUPER_ADMIN") || has("CIRCLE_MANAGER");
  const managesUsers = has("SUPER_ADMIN") || has("TECH_ADMIN");
  const teacher = has("TEACHER");
  const reciter = has("RECITER");
  const generalStaff = supervises || teacher || reciter || managesUsers;

  const sections: NavSection[] = [];
  const push = (key: string, label: string, icon: string, items: NavItem[]) => {
    if (items.length) sections.push({ key, label, icon, items });
  };

  // ── الرئيسية ──
  if (generalStaff)
    push("home", L.grpHome, "home", [{ label: L.home, href: "/" }]);

  // ── التشغيل ──
  if (teacher || supervises) {
    const operateItems: NavItem[] = [{ label: L.unified, href: "/admin/unified" }];
    operateItems.push({
      label: L.circles,
      href: "/admin/circles",
      tabs: [
        { label: L.tabCircles,    href: "/admin/circles"     },
        { label: L.tabAttendance, href: "/admin/attendance"  },
        { label: L.tabArifs,      href: "/admin/arifs"       },
      ],
    });
    if (supervises)
      operateItems.push({
        label: L.students,
        href: "/admin/students",
        tabs: [
          { label: L.tabStudentsList,   href: "/admin/students"         },
          { label: L.tabStudentsNew,    href: "/admin/students/new"     },
          { label: L.tabStudentsImport, href: "/admin/students/import"  },
        ],
      });
    push("operate", L.grpOperate, "grid", operateItems);
  }

  // ── المتابعة ──
  if (teacher || supervises || reciter) {
    const followItems: NavItem[] = [];
    // التقارير
    if (teacher || supervises) {
      followItems.push({
        label: L.reports,
        href: "/admin/analytics",
        tabs: [
          { label: L.tabAnalytics,   href: "/admin/analytics" },
          { label: L.tabDailyReport, href: "/admin/report"    },
        ],
      });
    }
    // الحصاد
    if (teacher || supervises || reciter)
      followItems.push({ label: L.hasad, href: "/admin/hasad" });
    // المناهج
    if (teacher || supervises || reciter)
      followItems.push({
        label: L.curricula,
        href: "/programs/maraqi",
        tabs: [
          { label: L.tabMaraqi,    href: "/programs/maraqi"      },
          { label: L.tabCivilBase, href: "/programs/civil-base"  },
        ],
      });
    push("follow", L.grpFollow, "chart", followItems);
  }

  // ── التحفيز ──
  if (supervises) {
    push("motivate", L.grpMotivate, "star", [
      {
        label: L.pointsBadges,
        href: "/admin/economy",
        tabs: [
          { label: L.tabEconomy,     href: "/admin/economy"      },
          { label: L.tabGamification, href: "/admin/gamification" },
        ],
      },
      {
        label: L.marketBidder,
        href: "/admin/market",
        tabs: [
          { label: L.tabMarketAdmin, href: "/admin/market" },
          { label: L.tabBidder,      href: "/bidder"       },
          { label: L.tabSell,        href: "/sell"         },
        ],
      },
      { label: L.eventsTrips, href: "/admin/events" },
      {
        label: L.mosqueScreen,
        href: "/admin/display",
        tabs: [
          { label: L.tabDisplaySettings, href: "/admin/display" },
          { label: L.tabDisplayScreen,   href: "/display"       },
        ],
      },
    ]);
  }

  // ── مُدَّكِر (§٤٤ يُكمله PR8) ──
  // طاقم مُدَّكِر مُحصَّر
  if ((hasStaff("MANAGER") || hasStaff("ADMIN")) && !supervises) {
    push("muddakirAdmin", L.grpMuddakir, "book", [
      {
        label: L.muddakirAdmin,
        href: "/admin/muddakir",
        tabs: [
          { label: L.tabMuddakirOverview,  href: "/admin/muddakir"           },
          { label: L.tabMuddakirHafiz,     href: "/admin/muddakir/hufaz"     },
          { label: L.tabMuddakirStaff,     href: "/admin/muddakir/staff"     },
          { label: L.tabMuddakirRequests,  href: "/admin/muddakir/requests"  },
          { label: L.tabMuddakirSettings,  href: "/admin/muddakir/settings"  },
        ],
      },
    ]);
  }
  if (supervises) {
    push("muddakirSupervise", L.grpMuddakir, "book", [
      {
        label: L.muddakirAdmin,
        href: "/admin/muddakir",
        tabs: [
          { label: L.tabMuddakirOverview,  href: "/admin/muddakir"           },
          { label: L.tabMuddakirHafiz,     href: "/admin/muddakir/hufaz"     },
          { label: L.tabMuddakirStaff,     href: "/admin/muddakir/staff"     },
          { label: L.tabMuddakirRequests,  href: "/admin/muddakir/requests"  },
          { label: L.tabMuddakirSettings,  href: "/admin/muddakir/settings"  },
        ],
      },
    ]);
  }
  if ((has("ARIF") || hasStaff("SUPERVISOR")) && !supervises) {
    push("muddakirSupervisor", L.grpMuddakir, "book", [
      {
        label: L.muddakirSupervisor,
        href: "/muddakir/supervisor",
        tabs: [
          { label: L.tabMuddakirSupervisorList, href: "/muddakir/supervisor" },
          { label: L.tabMuddakirMeeting,        href: "/muddakir/meeting"    },
        ],
      },
    ]);
  }
  if ((reciter || hasStaff("EXAMINER")) && !supervises) {
    push("muddakirExam", L.grpMuddakir, "book", [
      { label: L.muddakirRecitation, href: "/muddakir/recitation" },
    ]);
  }
  if (options?.isHafiz) {
    push("muddakirHafiz", L.grpMuddakir, "book", [
      {
        label: L.muddakirHafiz,
        href: "/muddakir",
        tabs: [
          { label: L.muddakirHafiz,    href: "/muddakir"       },
          { label: L.tabMuddakirOverview, href: "/muddakir/path" },
        ],
      },
    ]);
  }

  // ── الأسرة والطالب ──
  const familyItems: NavItem[] = [];
  if (has("GUARDIAN"))
    familyItems.push({
      label: L.guardianFollow,
      href: "/guardian",
      tabs: [
        { label: L.tabGuardianChildren, href: "/guardian"         },
        { label: L.tabExcuse,           href: "/guardian/excuse"  },
        { label: L.tabHomeScreen,       href: "/guardian/screen"  },
        { label: L.tabGuardianEvents,   href: "/guardian/events"  },
      ],
    });
  if (has("STUDENT"))
    familyItems.push({ label: L.myJourney, href: "/me/journey" });
  if (has("STUDENT") || has("GUARDIAN"))
    familyItems.push({ label: L.messages, href: "/messages" });
  if (familyItems.length)
    push("family", L.grpFamily, "users", familyItems);

  // ── البيدر (للطالب ووليّ الأمر — مباشرة، بلا إدارة السوق) ──
  if ((has("STUDENT") || has("GUARDIAN")) && !supervises)
    push("bidder", L.marketBidder, "gift", [
      { label: L.marketBidder, href: "/bidder" },
    ]);

  // ── المانحون ──
  if (has("DONOR"))
    push("donors", L.grpDonors, "heart", [
      { label: L.donorDashboard, href: "/admin/donor" },
    ]);

  // ── البائع ──
  if (has("SELLER") && !supervises)
    push("market", L.marketBidder, "bag", [
      { label: L.tabSell, href: "/sell" },
    ]);

  // ── الإدارة ──
  if (supervises || managesUsers) {
    const settingsItems: NavItem[] = [];
    if (supervises || managesUsers)
      settingsItems.push({
        label: L.adminSettings,
        href: "/admin/users",
        tabs: [
          { label: L.tabUsers,   href: "/admin/users" },
          { label: L.tabLists,   href: "/admin/lists"  },
          { label: L.tabArchive, href: "/admin/trash"  },
        ],
      });
    push("adminSettings", L.grpAdmin, "settings", settingsItems);
  }

  return sections;
}
