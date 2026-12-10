"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";

import { tAppshell } from "@/i18n/ar/appshell";
import { getContexts, type UserContext } from "@/lib/home-for";
import { ui, sp } from "./tokens";
import { navSections } from "./nav";
import { Skeleton } from "./Skeleton";
import { CommandPalette } from "./CommandPalette";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NameCompletionPrompt } from "./NameCompletionPrompt";
import { DemoBanner } from "./DemoBanner";

const BRAND = "حلقات الشيخ محمد البراك";
const STAFF_ROLES = ["TEACHER", "CIRCLE_MANAGER", "SUPER_ADMIN", "RECITER", "REGISTRAR"];

/** أيقونة القائمة داخل إطارٍ مثمّنٍ رفيع (م١) — ذهبيٌّ للنشط، باهتٌ لغيره. */
function NavOcta({ active }: { active: boolean }) {
  const c = active ? ui.color.sidebarAccent : ui.color.sidebarMuted;
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <polygon points="8,2 16,2 22,8 22,16 16,22 8,22 2,16 2,8" fill="none" stroke={c} strokeWidth={1.4} />
      <circle cx={12} cy={12} r={2.4} fill={c} />
    </svg>
  );
}

export interface Crumb { label: string; href?: string }

export interface AppShellProps {
  roles: string[];
  /** أدوار المدّكر المُحصَّرة (§٢) — لإظهار شريط مدير/إداريّ البرنامج ولو بلا دورٍ عامّ. */
  muddakirStaff?: string[];
  /** هل المستخدم حافظٌ ملتحقٌ بالمدّكر؟ — لإظهار رابط التطبيق في الشريط. */
  isHafiz?: boolean;
  userName?: string;
  /** مسار الصفحة الحاليّة — لإبراز العنوان النشط وفتح قسمه. */
  activeHref?: string;
  /** عنوان الصفحة في صدر المحتوى. */
  title: string;
  /** مسار التنقّل الصغير (اختياريّ). */
  crumbs?: Crumb[];
  /** يُظهر شريط التحذير التجريبيّ الأصفر أعلى المحتوى. */
  showDemoBanner?: boolean;
  children: ReactNode;
}

/**
 * هيكل اللوحة (قرار محمد): شريطٌ جانبيٌّ على اليمين (الشعار أعلاه، أقسامٌ قابلةٌ
 * للطيّ محكومةٌ بالدور، القسم الحاليّ مفتوح، العنوان النشط برونزيّ)، والمحتوى
 * على اليسار بعنوانه ومساره. على الجوّال يُطوى الشريط ويُفتح بزرّ. عرضٌ فقط.
 */
export function AppShell({ roles, muddakirStaff, isHafiz, userName, activeHref, title, crumbs, showDemoBanner, children }: AppShellProps) {
  const sections = navSections(roles, muddakirStaff ?? [], { isHafiz });
  const isStaff = roles.some((r) => STAFF_ROLES.includes(r)) || (muddakirStaff?.length ?? 0) > 0;
  const [drawer, setDrawer] = useState(false);
  const [isDemo, setIsDemo] = useState(showDemoBanner ?? false);
  useEffect(() => {
    if (!showDemoBanner) setIsDemo(document.cookie.includes("demo-role="));
  }, [showDemoBanner]);

  const contexts = getContexts(roles, muddakirStaff ?? []);
  const [activeCtx, setActiveCtx] = useState<UserContext>("circles");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("albrrak.active-ctx") as UserContext | null;
      if (saved && contexts.includes(saved)) setActiveCtx(saved);
      else if (contexts.length) setActiveCtx(contexts[0]);
    } catch { /* لا بأس */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // القسم الذي فيه الصفحة الحاليّة يبدأ مفتوحاً؛ إن لم يُعرف فأوّل قسمٍ للسياق النشط.
  const ctxFirstKey = activeCtx === "muddakir"
    ? (sections.find((s) => s.key === "muddakirAdmin")?.key ?? sections[0]?.key)
    : sections[0]?.key;
  const activeKey = sections.find((s) => s.items.some((it) => it.href === activeHref))?.key ?? ctxFirstKey;

  const switchCtx = (ctx: UserContext) => {
    setActiveCtx(ctx);
    try { localStorage.setItem("albrrak.active-ctx", ctx); } catch { /* لا بأس */ }
    // افتح القسم المقابل فورًا
    const targetKey = ctx === "muddakir"
      ? sections.find((s) => s.key === "muddakirAdmin")?.key
      : sections.find((s) => ["home", "operate", "circles"].includes(s.key))?.key;
    if (targetKey) {
      setOverrides((p) => {
        const next = { ...p, [targetKey]: true };
        try { localStorage.setItem("albrrak.nav.open", JSON.stringify(next)); } catch { /* لا بأس */ }
        return next;
      });
    }
  };

  // Active section defaults open; user override persists in localStorage between visits.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try { const raw = localStorage.getItem("albrrak.nav.open"); if (raw) setOverrides(JSON.parse(raw) as Record<string, boolean>); } catch { /* لا بأس */ }
  }, []);
  const isOpen = (key: string) => overrides[key] ?? key === activeKey;
  const toggle = (key: string) =>
    setOverrides((p) => {
      const next = { ...p, [key]: !(p[key] ?? key === activeKey) };
      try { localStorage.setItem("albrrak.nav.open", JSON.stringify(next)); } catch { /* لا بأس */ }
      return next;
    });

  const aside = (
    <aside className={`appshell-aside${drawer ? " open" : ""}`} style={{ background: ui.color.sidebar, color: ui.color.sidebarText }}>
      <div style={{ padding: sp(4), borderBottom: `1px solid ${ui.color.sidebarDivider}`, display: "flex", alignItems: "center", gap: sp(2) }}>
        <Link href="/" aria-label={BRAND} onClick={() => setDrawer(false)} style={{ display: "flex", alignItems: "center", gap: sp(2), textDecoration: "none" }}>
          <Image src="/png/logo.png" alt={BRAND} height={44} width={62} style={{ width: "auto", height: 44 }} priority />
          <span style={{ fontWeight: 700, fontSize: ui.text.base, color: ui.color.sidebarText, lineHeight: 1.2 }}>{tAppshell("brandLine1")}<br />{tAppshell("brandLine2")}</span>
        </Link>
      </div>

      <nav style={{ padding: sp(2), flex: 1 }}>
        {/* الدور لم يصل بعد ⟵ هيكلٌ نابض، لا قائمةٌ مفترضة (إصلاح وميض شريط الطالب). */}
        {sections.length === 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: sp(2), padding: sp(2) }}>
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={28} />)}
          </div>
        )}
        {sections.map((s) => {
          const open = isOpen(s.key);
          return (
            <div key={s.key} style={{ marginBottom: sp(1) }}>
              <button
                onClick={() => toggle(s.key)}
                aria-expanded={open}
                style={{
                  width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
                  background: "transparent", border: "none", cursor: "pointer",
                  padding: `${sp(2.5)} ${sp(3)}`, borderRadius: ui.radius.md,
                  fontFamily: ui.font, fontSize: ui.text.xs, fontWeight: 700, color: ui.color.sidebarAccent,
                }}
              >
                <span>{s.label}</span>
                <span style={{ color: ui.color.sidebarMuted, fontSize: ui.text.xs, transform: open ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform .15s" }}>▾</span>
              </button>
              {open && (
                <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: `${sp(1)} 0` }}>
                  {s.items.map((it) => {
                    const active = it.href === activeHref;
                    return (
                      <Link
                        key={it.href}
                        href={it.href}
                        prefetch={false}
                        onClick={() => setDrawer(false)}
                        style={{
                          display: "flex", alignItems: "center", gap: sp(2),
                          textDecoration: "none", fontSize: ui.text.base, fontWeight: active ? 700 : 600,
                          color: ui.color.sidebarText,
                          background: active ? ui.color.sidebarActiveBg : "transparent",
                          padding: `${sp(2)} ${sp(3)}`, marginInlineStart: sp(2),
                          borderInlineStart: `3px solid ${active ? ui.color.sidebarAccent : "transparent"}`,
                          borderRadius: `0 ${ui.radius.md} ${ui.radius.md} 0`,
                        }}
                      >
                        <NavOcta active={active} />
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

      {/* قبّة المسجد أسفل الشريط (زخرفيّ، كسولٌ، يتلاشى إن تعذّر التحميل) */}
      <div style={{ padding: sp(3), display: "flex", justifyContent: "center", opacity: 0.55 }}>
        <img src="/brand/sidebar-mosque.webp" alt="" aria-hidden="true" loading="lazy" style={{ width: "72%", maxWidth: 170, height: "auto" }} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
      </div>
    </aside>
  );

  return (
    <div dir="rtl" className="appshell" style={{ background: ui.color.bg, fontFamily: ui.font, color: ui.color.text }}>
      {aside}
      {drawer && <div className="appshell-backdrop open" onClick={() => setDrawer(false)} />}

      <main className="appshell-main">
        {isDemo && <DemoBanner />}
        <div style={{ display: "flex", alignItems: "center", gap: sp(3), padding: `${sp(3)} ${sp(6)}`, borderBottom: `1px solid ${ui.color.border}`, background: ui.color.surface }}>
          <button
            className="appshell-menubtn"
            onClick={() => setDrawer(true)}
            aria-label="فتح القائمة"
            style={{ border: `1px solid ${ui.color.border}`, background: ui.color.surface, borderRadius: ui.radius.md, padding: `${sp(1.5)} ${sp(2.5)}`, cursor: "pointer", fontSize: ui.text.lg, lineHeight: 1, color: ui.color.primary }}
          >
            ☰
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            {crumbs && crumbs.length > 0 && (
              <nav style={{ fontSize: ui.text.xs, color: ui.color.muted, marginBottom: 2 }}>
                {crumbs.map((c, i) => (
                  <span key={i}>
                    {i > 0 && <span style={{ margin: `0 ${sp(1)}` }}>›</span>}
                    {c.href ? <Link href={c.href} style={{ color: ui.color.muted, textDecoration: "none" }}>{c.label}</Link> : c.label}
                  </span>
                ))}
              </nav>
            )}
            <h1 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 700, color: ui.color.text }}>{title}</h1>
          </div>
          {contexts.length > 1 && (
            <div style={{ display: "flex", gap: sp(1) }} data-testid="role-switcher">
              {contexts.map((ctx) => (
                <button
                  key={ctx}
                  onClick={() => switchCtx(ctx)}
                  aria-pressed={ctx === activeCtx}
                  style={{
                    padding: `${sp(1)} ${sp(2.5)}`, borderRadius: ui.radius.md, cursor: "pointer",
                    border: `1px solid ${ctx === activeCtx ? ui.color.primary : ui.color.border}`,
                    background: ctx === activeCtx ? `${ui.color.primary}1a` : ui.color.surface,
                    color: ctx === activeCtx ? ui.color.primary : ui.color.muted,
                    fontFamily: ui.font, fontSize: ui.text.xs, fontWeight: ctx === activeCtx ? 700 : 400,
                    whiteSpace: "nowrap",
                  }}
                >
                  {ctx === "circles" ? tAppshell("ctxCircles") : tAppshell("ctxMuddakir")}
                </button>
              ))}
            </div>
          )}
          {isStaff && (
            <button
              className="appshell-searchbtn"
              onClick={() => window.dispatchEvent(new Event("albrrak:search"))}
              aria-label="بحث"
              style={{ display: "flex", alignItems: "center", gap: sp(2), border: `1px solid ${ui.color.border}`, background: ui.color.surface, borderRadius: ui.radius.md, padding: `${sp(1.5)} ${sp(3)}`, cursor: "pointer", color: ui.color.muted, fontFamily: ui.font, fontSize: ui.text.xs, whiteSpace: "nowrap" }}
            >
              <span className="appshell-searchbtn-text">{tAppshell("search")}</span>
              <svg className="appshell-searchbtn-icon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx={11} cy={11} r={8} /><line x1={21} y1={21} x2={16.65} y2={16.65} /></svg>
              <kbd className="appshell-searchbtn-text" style={{ border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.sm, padding: "0 4px", fontSize: 12 }}>Ctrl K</kbd>
            </button>
          )}
          <ThemeToggle />
          <LanguageSwitcher />
          {userName && <span style={{ fontSize: ui.text.xs, color: ui.color.muted, whiteSpace: "nowrap" }}>{userName}</span>}
        </div>

        <div style={{ padding: sp(6) }}>{children}</div>
      </main>
      {isStaff && <CommandPalette />}
      {userName !== undefined && <NameCompletionPrompt currentName={userName ?? ""} />}
    </div>
  );
}
