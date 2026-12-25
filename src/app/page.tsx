"use client";
/* eslint-disable @next/next/no-img-element -- شعارٌ من public/ بأبعادٍ ثابتة؛ لا يحتاج next/image. */

import { DECOR } from "@/lib/brand-assets";
import { fill } from "@/lib/ui-format";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { homeFor, landingAfterLogin } from "@/lib/home-for";
import { savedModeHome } from "@/lib/admin-mode";
import { hasSession } from "@/lib/browser-session";
import { AppShell, Button, Card, NabawiBackdrop, Stat, Skeleton, BrandStar, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";

// الصفحة الرئيسة: للزائر واجهةٌ ترحيبيّة، وللداخل ملخّصٌ حسب دوره داخل اللوحة (الشريط الجانبيّ).
// المنطق (جلب الجلسة و/api/me و/api/summary) بلا مساسٍ بأي قاعدة عمل — قراءةٌ فقط.


type Tone = "primary" | "bronze" | "success" | "danger";
interface Me { name: string; roles: string[]; muddakirStaff?: string[]; isMuddakirHafiz?: boolean; student?: unknown }
interface Card { key: string; label: string; value: string; hint?: string; tone: Tone; href: string }
interface NextStep { title: string; cta: string; href: string; tone: "primary" | "bronze" | "success" }
interface Summary { scope: string; greeting: string; nextStep: NextStep; cards: Card[]; meta?: { teacherCircleCount?: number } }

export default function Home() {
  const tp = useT("pages");
  const tHome = useT("home");
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ready, setReady] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    void (async () => {
      // من له جلسةٌ محفوظة لا يرى واجهة الزائر، ولو تأخّرت الشبكة: صفحة الدخول تنتظر معه ثمّ تفتح صفحته.
      const signedIn = hasSession(false);
      if (signedIn) setRedirecting(true);
      const wait = () => { if (signedIn) router.replace("/login"); };
      try {
        const { data: { session } } = await supabaseBrowser().auth.getSession();
        if (!session) { if (hasSession(false)) return wait(); }
        else {
          const auth = { authorization: `Bearer ${session.access_token}` };
          const meRes = await fetch("/api/me", { headers: auth }).catch(() => null);
          if (!meRes || meRes.status >= 500) return wait();
          if (meRes.ok) {
            const meJson = (await meRes.json()) as Me;
            setMe(meJson);
            // كلّ دورٍ يفتح على صفحته. و«/» تبقى لمن تتوقّف وجهته على حلقاته، ولمن لا صفحة لدوره.
            const landing = savedModeHome(meJson) ?? landingAfterLogin(meJson);
            if (landing !== "/") { setRedirecting(true); router.replace(landing); return; }
            setRedirecting(false);
            const sumRes = await fetch("/api/summary", { headers: auth });
            if (sumRes.ok) {
              const sumJson = (await sumRes.json()) as Summary;
              setSummary(sumJson);
              const redirect = homeFor({ ...meJson, teacherHasCircles: (sumJson.meta?.teacherCircleCount ?? 0) > 0 });
              if (redirect) { setRedirecting(true); router.replace(redirect); return; }
            }
          }
        }
        setRedirecting(false);
      } catch {
        setRedirecting(false);
        /* اللوحة إضافةٌ لا تُعطّل الصفحة إن فشلت */
      } finally {
        setReady(true);
      }
    })();
  }, [router]);

  // ── الزائر: واجهةٌ ترحيبيّة بلمسةٍ نبويّة (صفحة الزائر فقط — لا حالة المستخدم الداخل) ──
  if (!me && !redirecting) {
    return (
      <main style={{ background: "linear-gradient(160deg, var(--login-bg-from), var(--login-bg-to))", minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text,
        position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(4), padding: sp(6) }}>
        <NabawiBackdrop />
        <img src="/png/logo.png" alt={tp("brand")} style={{ position: "relative", zIndex: 1, height: 96, width: "auto" }} />
        <Card style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: 440, textAlign: "center",
          border: `1px solid ${ui.color.goldLine}`, boxShadow: ui.shadowGold }}>
          <h1 style={{ fontSize: ui.text.xxl, fontWeight: 700, margin: 0 }}>{tp("platform")}{" "}{tp("brand")}</h1>
          <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", justifyContent: "center", marginTop: sp(5) }}>
            <Link href="/apply"><Button variant="primary">{tHome("applyBtn")}</Button></Link>
            <Link href="/login"><Button variant="ghost">{tHome("loginBtn")}</Button></Link>
          </div>
          {ready && <p style={{ fontSize: ui.text.xs, color: ui.color.muted, opacity: 0.8, marginTop: sp(4), marginBottom: 0 }}>{tHome("loginPrompt")}</p>}
        </Card>
      </main>
    );
  }

  // ── شاشة تحويلٍ ريثما تُفتح صفحة دوره ──
  if (!me || redirecting) {
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.muted, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p>{tHome("redirecting")}</p>
      </main>
    );
  }

  // ── الداخل: اللوحة بالشريط الجانبيّ + الملخّص ──
  return (
    <AppShell roles={me.roles} muddakirStaff={me.muddakirStaff} userName={me.name} activeHref="/" title={fill(tp("hello"), { p0: me.name })}
      crumbs={[{ label: tp("home") }]}>
      {!summary ? (
        // لا شاشة فارغة: نبضةُ تحميلٍ ريثما يصل الملخّص.
        <div style={{ display: "flex", flexDirection: "column", gap: sp(4) }}>
          <Skeleton height={72} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: sp(4) }}>
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={110} />)}
          </div>
        </div>
      ) : (
        <>
          {/* بطاقة الترحيب بالهوية الجديدة (hero كسولٌ، يتلاشى إن تعذّر تحميله) */}
          <WelcomeCard name={me.name} greeting={summary.greeting} />

          {/* الخطوة التالية — يقترحها النظام، لا مجرّد أرقام */}
          <NextStepBanner step={summary.nextStep} />

          <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: sp(4), marginTop: sp(6) }}>
            {summary.cards.map((c) => (
              <Link key={c.key} href={c.href} style={{ textDecoration: "none" }}>
                <Stat label={c.label} value={c.value} hint={c.hint} tone={c.tone} />
              </Link>
            ))}
          </section>
        </>
      )}
    </AppShell>
  );
}

// بطاقة الترحيب — hero «رحل» مع تحيّةٍ وخطوةٍ بصريّة بالهوية الجديدة. الصورة كسولةٌ وتتلاشى إن غابت.
function WelcomeCard({ name, greeting }: { name: string; greeting: string }) {
  const tHome = useT("home");
  return (
    <Card style={{ overflow: "hidden", padding: 0, display: "flex", alignItems: "stretch", border: `1px solid ${ui.color.goldLine}`, marginBottom: sp(4) }}>
      <div style={{ flex: 1, padding: sp(5), display: "flex", flexDirection: "column", justifyContent: "center", gap: sp(2), minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: sp(2) }}>
          <BrandStar size={22} />
          <h2 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 700, color: ui.color.text }}>{tHome("greetingPrefix")}{name}</h2>
        </div>
        <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.base }}>{greeting}</p>
      </div>
      <img src={DECOR.homeRehal} alt="" aria-hidden="true" loading="lazy"
        style={{ width: "36%", maxWidth: 300, objectFit: "cover", borderInlineStart: `1px solid ${ui.color.border}` }}
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
    </Card>
  );
}

// شريط «الخطوة التالية» — دعوةٌ واحدةٌ للإجراء (لا قائمة اختياراتٍ يحتار فيها).
function NextStepBanner({ step }: { step: NextStep }) {
  const tHome = useT("home");
  const accent = { primary: ui.color.primary, bronze: ui.color.bronze, success: ui.color.success }[step.tone];
  return (
    <Card style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: sp(4), flexWrap: "wrap", borderInlineStart: `4px solid ${accent}` }}>
      <div>
        <div style={{ fontSize: ui.text.xs, fontWeight: 600, color: ui.color.muted, marginBottom: 2 }}>{tHome("nextStepLabel")}</div>
        <div style={{ fontSize: ui.text.lg, fontWeight: 700, color: ui.color.text }}>{step.title}</div>
      </div>
      <Link href={step.href}><Button variant={step.tone === "bronze" ? "bronze" : "primary"}>{step.cta}</Button></Link>
    </Card>
  );
}
