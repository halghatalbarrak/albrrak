import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { bestHref, findActiveItem, navSections, type NavOptions } from "../nav";
import { navAr as L } from "@/i18n/ar/nav";
import { navEn } from "@/i18n/en/nav";
import { navRu } from "@/i18n/ru/nav";

// أقسام الشريط الجانبيّ — بنية إعادة التصميم (§١٣/٢٦/٣٧/٣٨): أقسامٌ، ولكلّ مدخلٍ تبويبات.
// (دوالُّ نقيّة؛ تنقّلٌ فقط بلا تغيير صلاحية.)

type Args = [roles: string[], staff?: string[], options?: NavOptions];
const keys = (...a: Args) => navSections(...a).map((s) => s.key);
/** كلّ الروابط: المداخل وتبويباتها. */
const hrefs = (...a: Args) => [...new Set(navSections(...a).flatMap((s) => s.items.flatMap((i) => [i.href, ...(i.tabs ?? []).map((t) => t.href)])))];
const item = (label: string, ...a: Args) => navSections(...a).flatMap((s) => s.items).find((i) => i.label === label);
const tabsOf = (label: string, ...a: Args) => (item(label, ...a)?.tabs ?? []).map((t) => t.href);

const ALL_CASES: Args[] = [
  ["SUPER_ADMIN"], ["CIRCLE_MANAGER"], ["TECH_ADMIN"], ["TEACHER"], ["RECITER"], ["ARIF"], ["STUDENT"], ["GUARDIAN"], ["SELLER"], ["DONOR"],
].map((r): Args => [r, [], { isHafiz: true }]).concat(["MANAGER", "ADMIN", "SUPERVISOR", "EXAMINER"].map((s): Args => [[], [s]]));

describe("navSections — الأقسام بحسب الدور", () => {
  it("المشرف العام ومدير الحلقات ⟵ الترتيب الكامل الثابت", () => {
    const full = ["home", "operate", "follow", "motivate", "muddakirAdmin", "programReports", "bidder", "adminSettings"];
    expect(keys(["SUPER_ADMIN"])).toEqual(full);
    expect(keys(["CIRCLE_MANAGER"])).toEqual(full);
    expect(keys(["TEACHER", "CIRCLE_MANAGER"])).toEqual(full); // اتّحادٌ لا إقصاء
  });

  it("الإعدادات: المستخدمون للمشرف العام والتقنيّ، والقوائم والأرشيف للمشرف والمدير", () => {
    expect(tabsOf(L.adminSettings, ["SUPER_ADMIN"])).toEqual(["/admin/users", "/admin/login-links", "/admin/lists", "/admin/holidays", "/admin/brand-images", "/admin/trash"]);
    expect(tabsOf(L.adminSettings, ["CIRCLE_MANAGER"])).toEqual(["/admin/lists", "/admin/holidays", "/admin/trash"]);
    expect(tabsOf(L.adminSettings, ["TECH_ADMIN"])).toEqual(["/admin/users", "/admin/login-links"]);
    expect(keys(["TECH_ADMIN"])).toEqual(["home", "bidder", "adminSettings"]);
    expect(item(L.adminSettings, ["CIRCLE_MANAGER"])!.href).toBe("/admin/lists");
  });

  it("الطلاب: طلبات القيد باقيةٌ للبتّ فيها؛ والاستيراد للمشرف العام وحده", () => {
    const base = ["/admin/students", "/admin/students/new", "/admin/applications", "/admin/approvals", "/admin/enrollment", "/admin/placement"];
    expect(tabsOf(L.students, ["SUPER_ADMIN"])).toEqual([...base, "/admin/students/import"]);
    expect(tabsOf(L.students, ["CIRCLE_MANAGER"])).toEqual(base);
  });

  it("الحلقات: الحضور والعرفاء، وقفل الحضور للمشرف وحده", () => {
    expect(tabsOf(L.circles, ["SUPER_ADMIN"])).toEqual(["/admin/circles", "/admin/attendance", "/admin/attendance/period", "/admin/attendance-lock", "/admin/arifs", "/admin/substitutes"]);
    expect(tabsOf(L.circlesMine, ["TEACHER"])).toEqual(["/admin/circles", "/admin/attendance", "/admin/attendance/period", "/admin/arifs", "/admin/substitutes"]);
  });

  it("المعلّم ⟵ بلا طلاب ولا تحفيز ولا مُدَّكِر ولا إعدادات", () => {
    expect(keys(["TEACHER"])).toEqual(["home", "operate", "follow", "programReports", "bidder"]);
    expect(hrefs(["TEACHER"])).not.toContain("/admin/students");
    expect(hrefs(["TEACHER"])).toContain("/admin/placement"); // يسكّن في حلقته
    expect(hrefs([], ["MANAGER"])).toContain("/admin/muddakir/placement");
    for (const role of ["ADMIN", "SUPERVISOR", "EXAMINER"]) expect(hrefs([], [role])).not.toContain("/admin/muddakir/placement");
  });

  it("المُسمِّع ⟵ المتابعة وسرد مُدَّكِر", () => {
    expect(keys(["RECITER"])).toEqual(["home", "follow", "muddakirExam", "bidder"]);
    expect(hrefs(["RECITER"])).toContain("/muddakir/recitation");
    expect(hrefs(["RECITER"])).not.toContain("/admin/report");
  });

  it("الطالب ⟵ رحلته وصفحته والرسائل والبيدر", () => {
    expect(keys(["STUDENT"])).toEqual(["family", "programReports", "bidder"]);
    expect(hrefs(["STUDENT"])).toEqual(["/me/journey", "/me", "/messages", "/reports", "/bidder"]);
  });

  it("«صفحتي» لصاحب سجلّ الطالب وحده، ولو حمل الدور", () => {
    for (const r of [["STUDENT"], ["STUDENT", "SUPER_ADMIN"]]) expect(hrefs(r, [], { hasStudent: false }).filter((h) => h.startsWith("/me/") || h === "/me")).toEqual([]);
    expect(hrefs(["TEACHER"], [], { hasStudent: true })).toContain("/me");
  });

  it("وليّ الأمر ⟵ أبناؤه والرسائل والبيدر، بلا صفحة طالبٍ ولا إدارة سوق", () => {
    expect(keys(["GUARDIAN"])).toEqual(["family", "programReports", "bidder"]);
    expect(hrefs(["GUARDIAN"])).toEqual(["/guardian", "/guardian/journey", "/guardian/events", "/guardian/screen", "/messages", "/reports", "/bidder"]);
    expect(hrefs(["STUDENT", "GUARDIAN"]).filter((h) => h === "/messages")).toHaveLength(1);
  });

  it("البيدر لكلّ دورٍ مشاهدةً، و«الجني» لأمين البيدر وحده، وإدارته للإدارة وحدها", () => {
    for (const a of ALL_CASES) {
      expect(hrefs(...a).filter((h) => h === "/bidder"), JSON.stringify(a)).toHaveLength(1);
      expect(hrefs(...a).includes("/sell"), JSON.stringify(a)).toBe(a[0].includes("SELLER"));
      expect(hrefs(...a).includes("/admin/market"), JSON.stringify(a)).toBe(a[0].some((r) => ["SUPER_ADMIN", "CIRCLE_MANAGER"].includes(r)));
    }
    expect(tabsOf(L.marketBidder, ["SUPER_ADMIN"])).toEqual(["/admin/market", "/bidder"]);
    expect(tabsOf(L.marketBidder, ["CIRCLE_MANAGER", "SELLER"])).toEqual(["/admin/market", "/bidder", "/sell"]);
  });

  it("أمين البيدر ⟵ البيدر والجني، والمانح ⟵ البيدر ولوحته", () => {
    expect(hrefs(["SELLER"])).toEqual(["/bidder", "/sell"]);
    expect(hrefs(["DONOR"])).toEqual(["/bidder", "/admin/donor"]);
  });

  it("بلا أدوار ⟵ [] (لا وميض)", () => {
    expect(navSections([])).toEqual([]);
    expect(navSections([], [])).toEqual([]);
  });

  it("المناهج: مراقي ثمّ القاعدة المدنية", () => {
    expect(tabsOf(L.curricula, ["TEACHER"])).toEqual(["/programs/maraqi", "/programs/civil-base"]);
  });

  it("لا تظهر /admin/session — اندمجت في الشاشة الموحّدة", () => {
    expect(hrefs(["TEACHER", "SUPER_ADMIN"])).not.toContain("/admin/session");
    expect(hrefs(["TEACHER", "SUPER_ADMIN"])).toContain("/admin/unified");
  });
});

describe("navSections — أدوار مُدَّكِر المُحصَّرة", () => {
  it("مدير البرنامج (MANAGER) ⟵ كلّ صفحاته", () => {
    expect(keys([], ["MANAGER"])).toEqual(["muddakirAdmin", "programReports", "bidder"]);
    for (const h of ["/admin/muddakir", "/admin/muddakir/requests", "/admin/muddakir/staff", "/admin/muddakir/tathbit",
      "/admin/muddakir/add-hafiz", "/admin/muddakir/import", "/muddakir/supervisor", "/muddakir/recitation", "/admin/events"])
      expect(hrefs([], ["MANAGER"])).toContain(h);
  });

  it("الإداريّ (ADMIN) ⟵ بلا طاقمٍ ولا لقاءٍ ولا سرد، وطلباته «طلباتي»", () => {
    expect(hrefs([], ["ADMIN"])).toEqual(["/admin/muddakir/overview", "/admin/muddakir", "/admin/muddakir/requests", "/admin/muddakir/tathbit", "/bidder"]);
    expect(item(L.muddakirAdmin, [], ["ADMIN"])!.tabs!.find((t) => t.href === "/admin/muddakir/requests")!.label).toBe(L.muddakirMyRequests);
  });

  it("المشرف (SUPERVISOR أو ARIF) ⟵ حفّاظي واللقاء الأسبوعيّ", () => {
    for (const a of [[[], ["SUPERVISOR"]], [["ARIF"]]] as Args[]) {
      expect(keys(...a)).toEqual(["muddakir", "bidder"]);
      expect(hrefs(...a)).toEqual(["/admin/muddakir", "/muddakir/supervisor", "/admin/muddakir/quran-day", "/admin/gamification", "/bidder"]);
    }
  });

  it("المختبِر (EXAMINER) ⟵ السرد", () => {
    expect(keys([], ["EXAMINER"])).toEqual(["muddakirExam", "bidder"]);
    expect(hrefs([], ["EXAMINER"])).toEqual(["/muddakir/recitation", "/bidder"]);
  });

  it("إرسال بيانات الدخول ⟵ لمدير برنامج مُدَّكِر، لا لبقيّة طاقمه ولا لمدير الحلقات", () => {
    expect(tabsOf(L.muddakirAdmin, [], ["MANAGER"])).toContain("/admin/login-links");
    for (const s of ["ADMIN", "SUPERVISOR", "EXAMINER"]) expect(hrefs([], [s])).not.toContain("/admin/login-links");
    expect(hrefs(["CIRCLE_MANAGER"])).not.toContain("/admin/login-links");
  });

  it("الحافظ ⟵ «يومي»، وبلا isHafiz لا يظهر القسم", () => {
    expect(item(L.muddakirHafiz, ["STUDENT"], [], { isHafiz: true })!.href).toBe("/muddakir");
    expect(keys(["STUDENT"])).not.toContain("muddakirHafiz");
  });
});

describe("navSections — سلامة الروابط والنشط واللغات", () => {
  it("كلّ رابطٍ في القائمة له صفحةٌ موجودة", () => {
    const missing = [...new Set(ALL_CASES.flatMap((a) => hrefs(...a)))]
      .filter((h) => !fs.existsSync(path.join(process.cwd(), "src/app", h, "page.tsx")));
    expect(missing).toEqual([]);
  });

  it("التبويب النشط أطولُ مطابقة", () => {
    const s = navSections(["SUPER_ADMIN"]);
    expect(findActiveItem(s, "/admin/students/import")!.href).toBe("/admin/students/import");
    expect(findActiveItem(s, "/admin/students/abc/placement")!.href).toBe("/admin/students");
    expect(findActiveItem(s, "/admin/muddakir/requests")!.section.key).toBe("muddakirAdmin");
    expect(findActiveItem(s, "/nowhere")).toBeNull();
    expect(bestHref(["/"], "/admin")).toBeNull();
  });

  it("en وru: كلّ النصوص مترجَمةٌ بلا حرفٍ عربيّ", () => {
    for (const dict of [navEn, navRu]) {
      expect(Object.keys(dict).sort()).toEqual(Object.keys(L).sort());
      expect(Object.values(dict).filter((v) => !v || /[؀-ۿ]/.test(v))).toEqual([]);
    }
    expect(navSections(["TEACHER"], [], { locale: "en" })[0].label).toBe("Home");
  });
});

describe("وضعا الإدارة: «الحلقات» و«مُدَّكِر»", () => {
  const admin = (mode: "circles" | "muddakir"): Args => [["SUPER_ADMIN"], [], { mode }];

  it("كلّ وضعٍ أقسامه وحدها، والإدارة مشتركة", () => {
    expect(keys(...admin("circles"))).toEqual(["home", "operate", "follow", "motivate", "programReports", "bidder", "adminSettings"]);
    expect(keys(...admin("muddakir"))).toEqual(["muddakirAdmin", "programReports", "bidder", "adminSettings"]);
    expect(keys(["TEACHER"], ["MANAGER"], { mode: "muddakir" })).toEqual(["muddakirAdmin", "programReports", "bidder"]);
    expect(keys(["TEACHER"], ["MANAGER"], { mode: "circles" })).toEqual(["home", "operate", "follow", "programReports", "bidder"]);
  });

  it("مُدَّكِر يفتح على «نظرة عامّة»، وفيه بيانات الحفّاظ والفعاليّات", () => {
    expect(item(L.muddakirAdmin, ...admin("muddakir"))!.href).toBe("/admin/muddakir/overview");
    for (const h of ["/admin/muddakir/students", "/admin/muddakir/placement", "/admin/muddakir/approvals", "/admin/muddakir/attendance", "/admin/muddakir/attendance/period", "/admin/muddakir/journey", "/admin/events"]) expect(hrefs(...admin("muddakir"))).toContain(h);
    expect(hrefs(...admin("muddakir"))).not.toContain("/admin/students");
    expect(hrefs(...admin("circles")).filter((h) => h.includes("muddakir"))).toEqual([]);
  });

  it("معلّمٌ في حلقته حفّاظ ⟵ حضورهم وتقاريرهم في «مُدَّكِر»، ولا شيء من إدارته", () => {
    const own = ["/admin/muddakir/attendance", "/admin/muddakir/attendance/period", "/admin/muddakir/journey"];
    expect(hrefs(["TEACHER"], [], { mode: "muddakir", teachesMuddakir: true })).toEqual([...own, "/admin/gamification", "/reports", "/bidder"]);
    expect(hrefs(["TEACHER"], [], { mode: "circles", teachesMuddakir: true }).filter((h) => own.includes(h))).toEqual([]);
  });
});
