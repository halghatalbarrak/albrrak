"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { shellText } from "@/i18n/shell";
import { AppshellKey } from "@/i18n/ar/appshell";
import { hasStudentPage, MUDDAKIR_HOME, roleHomes } from "@/lib/home-for";
import { signOut } from "@/lib/sign-out";
import { modeHome, saveMode } from "@/lib/admin-mode";
import { useAdminMode } from "@/lib/useAdminMode";
import { useMe } from "@/lib/useMe";
import { useNavCounts } from "@/lib/useNavCounts";
import { useLocale } from "@/i18n/useT";
import { dirFor } from "@/lib/locale";
import { ui, sp } from "./tokens";
import { navSections, findActiveItem } from "./nav";
import { DECOR } from "@/lib/brand-assets";
import { MuddakirNotices } from "@/components/MuddakirNotices";
import { PledgeGate } from "@/components/Pledge";
import { ReportLogos } from "@/components/ReportLogos";
import { BaydarDoor } from "./BaydarDoor";
import { SectionHero } from "./SectionHero";
import { Skeleton } from "./Skeleton";
import { TabCount } from "./TabCount";
import { ChatAlert } from "./ChatAlert";
import { CommandPalette } from "./CommandPalette";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NameCompletionPrompt } from "./NameCompletionPrompt";

const STAFF_ROLES = ["TEACHER", "CIRCLE_MANAGER", "SUPER_ADMIN", "RECITER", "REGISTRAR"];

// أيقونات خطّية لأقسام القائمة (§١٣)
function SectionIcon({ name, size = 14 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    home:     <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
    grid:     <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    chart:    <><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></>,
    star:     <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>,
    book:     <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></>,
    users:    <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>,
    gift:     <><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></>,
    heart:    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>,
    bag:      <><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? <circle cx={12} cy={12} r={5} />}
    </svg>
  );
}

export interface Crumb { label: string; href?: string }

export interface AppShellProps {
  roles: string[];
  muddakirStaff?: string[];
  isHafiz?: boolean;
  userName?: string;
  activeHref?: string;
  /** صفحة قرارٍ لا قائمة: بلا بطاقة الباب، فيظهر أوّل ما فيها من غير تمرير. */
  noHero?: boolean;
  title: string;
  crumbs?: Crumb[];
  /** يظهر في الترويسة بجوار العنوان (مثل حالة الاتصال). */
  headerExtra?: ReactNode;
  children: ReactNode;
}

/**
 * هيكل اللوحة — إعادة التصميم ٢٠٢٦ (§١٣):
 * شريط جانبيّ بأقسام + أيقونات + تبويبات أعلى الصفحة.
 * ارتفاع الترويسة يتغيّر بالمفتاح والعرض، فيُكتب في --shell-top ليقرأه ما يلصق تحتها.
 * من له أكثر من دورٍ يجد في كلّ صفحةٍ رئيسيّةٍ لدورٍ روابطَ صفحات أدواره الأخرى.
 */
export function AppShell({
  roles, muddakirStaff, isHafiz, userName, activeHref, noHero,
  title, crumbs, headerExtra, children,
}: AppShellProps) {
  const pathname = usePathname();
  const locale = useLocale();
  const tAppshell = (key: AppshellKey) => shellText(locale, key);
  const { me, loading } = useMe();
  // إلى أن يُعرف سجلّ الطالب لا تظهر «صفحتي»: ظهورُها ثمّ اختفاؤها أسوأ من تأخّرها.
  const hasStudent = loading ? false : hasStudentPage({ roles, student: me?.student });
  const who = { roles, muddakirStaff: muddakirStaff ?? me?.muddakirStaff ?? [] };
  const { mode, modes } = useAdminMode(who);
  const twoModes = modes.length > 1;
  const sections = navSections(roles, who.muddakirStaff, { isHafiz: isHafiz ?? me?.isMuddakirHafiz, isListener: me?.isListener, hasStudent, locale, mode: twoModes && mode ? mode : undefined });
  // المفتاح يغني عن رابطَي الحلقات ومُدَّكِر؛ تبقى روابط الأدوار الأخرى إن وُجدت.
  const allHomes = me ? roleHomes(me) : [];
  const homes = twoModes && allHomes.every((h) => ["admin", "circle", "muddakir"].includes(h.key)) ? [] : allHomes;
  // «سوق البيدر» ظاهرٌ في رئيسيّة كلّ دور. وللمانح فيها تبويب، ولوليّ الأمر زرٌّ في لوحة أبنائه.
  const atHome = !!me && !!pathname && pathname !== "/admin/donor" && pathname !== "/guardian" && (pathname === "/" || pathname === MUDDAKIR_HOME || allHomes.some((h) => h.href === pathname));
  const isStaff = roles.some((r) => STAFF_ROLES.includes(r)) || who.muddakirStaff.length > 0;

  const [drawer, setDrawer] = useState(false);

  const header = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = header.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(() => document.documentElement.style.setProperty("--shell-top", `${el.offsetHeight}px`));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const activeEntry = (pathname ? findActiveItem(sections, pathname) : null) ?? (activeHref ? findActiveItem(sections, activeHref) : null);
  const activeKey = activeEntry?.section.key ?? sections[0]?.key;

  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem("albrrak.nav.open");
      if (raw) setOverrides(JSON.parse(raw) as Record<string, boolean>);
    } catch { /* لا بأس */ }
  }, []);
  const isOpen = (key: string) => overrides[key] ?? key === activeKey;
  const toggle = (key: string) =>
    setOverrides((p) => {
      const next = { ...p, [key]: !(p[key] ?? key === activeKey) };
      try { localStorage.setItem("albrrak.nav.open", JSON.stringify(next)); } catch { /* لا بأس */ }
      return next;
    });

  const activeTabs = activeEntry?.item.tabs ?? null;
  const counts = useNavCounts(activeTabs && activeTabs.length > 1 && me ? activeEntry!.href : null, twoModes && mode ? mode : undefined);

  const aside = (
    <aside className={`appshell-aside${drawer ? " open" : ""}`}>
      {/* شعار */}
      <div style={{ padding: `${sp(2)} ${sp(3)}`, borderBottom: `1px solid ${ui.color.sidebarDivider}`, display: "flex", alignItems: "center", gap: sp(2) }}>
        <Link href="/" aria-label={tAppshell("brand")} onClick={() => setDrawer(false)} style={{ display: "flex", alignItems: "center", gap: sp(2), textDecoration: "none" }}>
          <Image src="/png/logo.png" alt={tAppshell("brand")} height={28} width={39} style={{ width: "auto", height: 28 }} priority />
          <span style={{ fontWeight: 700, fontSize: "13px", color: ui.color.sidebarText, lineHeight: 1.25 }}>
            {tAppshell("brandLine1")}<br />{tAppshell("brandLine2")}
          </span>
        </Link>
      </div>

      {/* الحساب على الجوّال: الاسم واللغة والوضع الداكن في سطرٍ تحت الشعار، بدل الترويسة */}
      <div className="appshell-account" role="group" aria-label={tAppshell("account")}>
        {userName && <span title={userName}>{userName}</span>}
        <LanguageSwitcher />
        <ThemeToggle />
      </div>

      {/* قائمة — القائمة كلّها تتحرّك مع ما قبلها وما بعدها، فلا شيء ثابتٌ في الأسفل */}
      <nav style={{ padding: `${sp(2)} ${sp(1)}` }}>
        {sections.length === 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: sp(2), padding: sp(2) }}>
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={28} />)}
          </div>
        )}
        {sections.map((s) => {
          const open = isOpen(s.key);
          const hasActive = s.key === activeKey;
          const isFlat = s.key === "home";
          return (
            <div key={s.key} style={{ marginBottom: 2 }}>
              {/* رأس القسم — يُخفى للقسم المسطّح (الرئيسية) */}
              {!isFlat && (
                <button
                  onClick={() => toggle(s.key)}
                  aria-expanded={open}
                  style={{
                    width: "100%", display: "flex", alignItems: "center", gap: sp(2),
                    background: "transparent", border: "none", cursor: "pointer",
                    padding: `${sp(1.5)} ${sp(3)}`, borderRadius: ui.radius.md,
                    fontFamily: ui.font, fontSize: "12px", fontWeight: 700,
                    color: hasActive ? ui.color.sidebarAccent : ui.color.sidebarMuted,
                    letterSpacing: ".04em",
                  }}
                >
                  <span style={{
                    display: "flex", alignItems: "center", justifyContent: "center",
                    width: 24, height: 24, borderRadius: "6px",
                    background: hasActive ? ui.color.sidebarTint : ui.color.sidebarActiveBg,
                    color: hasActive ? ui.color.sidebarAccent : ui.color.sidebarMuted,
                    flexShrink: 0,
                  }}>
                    <SectionIcon name={s.icon} />
                  </span>
                  <span style={{ flex: 1, textAlign: "start" }}>{s.label}</span>
                  <span style={{ color: ui.color.sidebarMuted, fontSize: 10, transform: open ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform .15s" }}>▾</span>
                </button>
              )}

              {/* مداخل */}
              {(open || isFlat) && (
                <div style={{ display: "flex", flexDirection: "column", gap: 1, paddingBottom: isFlat ? 0 : sp(1) }}>
                  {s.items.map((it) => {
                    const itActive = it === activeEntry?.item;
                    return (
                      <Link
                        key={it.href}
                        href={it.href}
                        prefetch={false}
                        onClick={() => setDrawer(false)}
                        style={{
                          display: "flex", alignItems: "center", justifyContent: "space-between",
                          textDecoration: "none", fontSize: "14px", fontWeight: itActive ? 700 : 500,
                          color: ui.color.sidebarText,
                          background: itActive ? ui.color.sidebarTint : "transparent",
                          padding: `${sp(2)} ${sp(3)}`,
                          marginInlineStart: isFlat ? 0 : sp(2),
                          borderInlineStart: `2px solid ${itActive ? ui.color.sidebarAccent : "transparent"}`,
                          borderStartEndRadius: ui.radius.md, borderEndEndRadius: ui.radius.md,
                          transition: "background .12s",
                        }}
                      >
                        <span>{it.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {(me || roles.length > 0) && (
        <button type="button" onClick={() => void signOut()} style={{
          minHeight: 44, margin: `0 ${sp(3)}`, borderRadius: ui.radius.md, cursor: "pointer",
          border: `1px solid ${ui.color.sidebarDivider}`, background: "transparent", color: ui.color.sidebarText,
          fontFamily: ui.font, fontSize: "14px",
        }}>{tAppshell("signOut")}</button>
      )}

      {/* قبّة المسجد */}
      <div style={{ padding: sp(3), display: "flex", justifyContent: "center", opacity: 0.5 }}>
        <img src={DECOR.sidebarMosque} alt="" aria-hidden="true" loading="lazy"
          style={{ width: "72%", maxWidth: 170, height: "auto" }}
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
      </div>
    </aside>
  );

  return (
    <div dir={dirFor(locale)} className="appshell" style={{ background: ui.color.bg, fontFamily: ui.font, color: ui.color.text }}>
      {aside}
      {drawer && <div className="appshell-backdrop open" onClick={() => setDrawer(false)} />}

      <main className="appshell-main">
        {/* الترويسة اللاصقة (§١) */}
        <div className="appshell-header" ref={header} style={{
          position: "sticky", top: 0, zIndex: 30,
          background: ui.color.headerBg, backdropFilter: "blur(6px)",
          borderBottom: `1px solid ${ui.color.border}`,
          padding: `${sp(3)} clamp(12px,2.4vw,28px)`,
          display: "flex", alignItems: "center", gap: sp(3),
        }}>
          <button
            className="appshell-menubtn"
            onClick={() => setDrawer(true)}
            aria-label={tAppshell("openMenu")}
            style={{
              border: `1px solid ${ui.color.border}`, background: ui.color.surface,
              borderRadius: ui.radius.md, padding: `${sp(1.5)} ${sp(2.5)}`,
              cursor: "pointer", fontSize: ui.text.lg, lineHeight: 1, color: ui.color.primary,
            }}
          >☰</button>

          <div style={{ flex: 1, minWidth: 0 }}>
            {crumbs && crumbs.length > 0 && (
              <nav style={{ fontSize: "12px", color: ui.color.muted, marginBottom: 2 }}>
                {crumbs.map((c, i) => (
                  <span key={i}>
                    {i > 0 && <span style={{ margin: `0 ${sp(1)}` }}>›</span>}
                    {c.href
                      ? <Link href={c.href} style={{ color: ui.color.muted, textDecoration: "none" }}>{c.label}</Link>
                      : c.label}
                  </span>
                ))}
              </nav>
            )}
            <h1 style={{
              margin: 0,
              fontSize: "clamp(20px,2.2vw,26px)", fontWeight: 700,
              color: ui.color.text, lineHeight: 1.35, letterSpacing: "-.2px",
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}>{title}</h1>
          </div>

          {headerExtra}

          {twoModes && (
            <nav className="appshell-modes" aria-label={tAppshell("modes")} data-testid="mode-switch">
              {modes.map((m) => (
                <Link key={m} href={modeHome(m, who)} prefetch={false} aria-current={m === mode ? "true" : undefined} onClick={() => saveMode(m)}>
                  {tAppshell(`mode_${m}`)}
                </Link>
              ))}
            </nav>
          )}

          <div className="appshell-header-actions" style={{ display: "flex", alignItems: "center", gap: sp(2) }}>
            <ThemeToggle />
            <LanguageSwitcher />
            {userName && <span style={{ fontSize: ui.text.xs, color: ui.color.muted, whiteSpace: "nowrap" }}>{userName}</span>}
          </div>

          {isStaff && (
          <button
            className="appshell-searchbtn"
            onClick={() => window.dispatchEvent(new Event("albrrak:search"))}
            aria-label={tAppshell("search").trim()}
            style={{
              display: "flex", alignItems: "center", gap: sp(2),
              border: `1px solid ${ui.color.border}`, background: ui.color.surface,
              borderRadius: ui.radius.md, padding: `${sp(1.5)} ${sp(3)}`,
              cursor: "pointer", color: ui.color.muted, fontFamily: ui.font,
              fontSize: ui.text.xs, whiteSpace: "nowrap",
            }}
          >
            <span className="appshell-searchbtn-text">{tAppshell("search")}</span>
            <svg className="appshell-searchbtn-icon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx={11} cy={11} r={8} /><line x1={21} y1={21} x2={16.65} y2={16.65} />
            </svg>
            <kbd className="appshell-searchbtn-text" style={{ border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.sm, padding: "0 4px", fontSize: 12 }}>Ctrl K</kbd>
          </button>
          )}
        </div>

        {/* شريط التبويبات — يظهر إن كان المدخل النشط له تبويبات (§١٣) */}
        {activeTabs && activeTabs.length > 1 && (
          <div className="appshell-tabs" role="tablist" style={{
            borderBottom: `1px solid ${ui.color.border}`,
            padding: `0 clamp(12px,2.4vw,28px)`,
            background: ui.color.surface,
            display: "flex", gap: 0, overflowX: "auto",
          }}>
            {activeTabs.map((tab) => {
              const tabActive = tab.href === activeEntry?.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  prefetch={false}
                  role="tab"
                  aria-selected={tabActive}
                  style={{
                    padding: `${sp(3)} ${sp(4)}`,
                    fontSize: "14px", fontWeight: tabActive ? 700 : 500,
                    color: tabActive ? ui.color.primary : ui.color.muted,
                    textDecoration: "none", whiteSpace: "nowrap",
                    borderBottom: tabActive ? `2px solid ${ui.color.primary}` : "2px solid transparent",
                    transition: "color .15s, border-color .15s",
                    display: "flex", alignItems: "center", gap: 6,
                  }}
                >
                  {tab.label}
                  <TabCount count={counts[tab.href]} pendingLabel={tAppshell("tabPending")} />
                </Link>
              );
            })}
          </div>
        )}

        {/* المحتوى */}
        <div style={{ padding: `${sp(4)} clamp(12px,2vw,24px)`, maxWidth: 1280, marginInline: "auto" }}>
          <ReportLogos print />
          {homes.length > 1 && homes.some((h) => h.href === pathname) && (
            <nav aria-label={tAppshell("myRoles")} data-testid="role-switcher" style={{ display: "flex", flexWrap: "wrap", gap: sp(2), marginBottom: sp(3) }}>
              {homes.map((h) => {
                const on = h.href === pathname;
                return (
                  <Link key={h.key} href={h.href} prefetch={false} aria-current={on ? "page" : undefined} style={{
                    display: "inline-flex", alignItems: "center", minHeight: 44, padding: `0 ${sp(4)}`, borderRadius: ui.radius.full,
                    border: `1px solid ${on ? ui.color.primary : ui.color.border}`, textDecoration: "none",
                    background: on ? ui.color.primary : ui.color.surface, color: on ? ui.color.onPrimary : ui.color.text,
                    fontSize: "14px", fontWeight: on ? 700 : 500, whiteSpace: "nowrap",
                  }}>{tAppshell(`home_${h.key}`)}</Link>
                );
              })}
            </nav>
          )}
          {atHome && <BaydarDoor label={tAppshell("baydar")} />}
          {!noHero && <SectionHero section={activeEntry?.section.key} />}
          {me && !me.impersonating && (me.isMuddakirHafiz || me.roles.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER")) && <ChatAlert activeHref={activeHref} />}
          {me && !me.impersonating && (me.isMuddakirHafiz || me.muddakirStaff?.length || me.roles.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER" || r === "ARIF")) && <MuddakirNotices activeHref={activeHref} />}
          {me?.isMuddakirHafiz && !me.impersonating && <PledgeGate />}
          {children}
        </div>
      </main>

      {isStaff && <CommandPalette />}
      {userName !== undefined && <NameCompletionPrompt currentName={userName ?? ""} />}
    </div>
  );
}
