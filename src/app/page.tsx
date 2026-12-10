"use client";
/* eslint-disable @next/next/no-img-element -- شعارٌ من public/ بأبعادٍ ثابتة؛ لا يحتاج next/image. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { muddakirLanding } from "@/lib/muddakir-landing";
import { homeFor } from "@/lib/home-for";
import { AppShell, Button, Card, NabawiBackdrop, Stat, Skeleton, BrandStar, ui, sp } from "@/components/ui";
import { tHome } from "@/i18n/ar/home";

// الصفحة الرئيسة: للزائر واجهةٌ ترحيبيّة، وللداخل ملخّصٌ حسب دوره داخل اللوحة (الشريط الجانبيّ).
// المنطق (جلب الجلسة و/api/me و/api/summary) بلا مساسٍ بأي قاعدة عمل — قراءةٌ فقط.

const BRAND = "حلقات الشيخ محمد البراك";

type Tone = "primary" | "bronze" | "success" | "danger";
interface Me { name: string; roles: string[]; muddakirStaff?: string[] }
interface Card { key: string; label: string; value: string; hint?: string; tone: Tone; href: string }
interface NextStep { title: string; cta: string; href: string; tone: "primary" | "bronze" | "success" }
interface Summary { scope: string; greeting: string; nextStep: NextStep; cards: Card[]; meta?: { teacherCircleCount?: number } }

export default function Home() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ready, setReady] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        // وضع التجربة: يعمل فقط حين يكون NEXT_PUBLIC_DEMO_MODE=1 في البنية — لا بكوكي وحده.
        const demoCookie =
          process.env.NEXT_PUBLIC_DEMO_MODE === "1"
            ? document.cookie.match(/demo-role=([^;]+)/)
            : null;
        const demoRole = demoCookie ? decodeURIComponent(demoCookie[1]) : null;

        if (demoRole) {
          const meRes = await fetch("/api/demo/me");
          if (meRes.ok) {
            const meJson = (await meRes.json()) as Me;
            setMe(meJson);
            const landing = muddakirLanding(meJson.roles, meJson.muddakirStaff ?? []);
            if (landing) { setRedirecting(true); router.replace(landing); return; }
            const sumRes = await fetch("/api/demo/summary");
            if (sumRes.ok) {
              const sumJson = (await sumRes.json()) as Summary;
              setSummary(sumJson);
              const { redirect } = homeFor({
                roles: meJson.roles,
                muddakirStaff: meJson.muddakirStaff ?? [],
                teacherHasCircles: sumJson.meta?.teacherCircleCount !== undefined
                  ? sumJson.meta.teacherCircleCount > 0
                  : undefined,
              });
              if (redirect) { setRedirecting(true); router.replace(redirect); return; }
            }
          }
          return;
        }

        const { data: { session } } = await supabaseBrowser().auth.getSession();
        if (session) {
          const auth = { authorization: `Bearer ${session.access_token}` };
          const meRes = await fetch("/api/me", { headers: auth });
          if (meRes.ok) {
            const meJson = (await meRes.json()) as Me;
            setMe(meJson);
            // صاحب وظيفة المدّكر بلا دورٍ عامّ: يُوجَّه مباشرةً إلى واجهة المدّكر (و١) لا لوحةٍ فارغة.
            const landing = muddakirLanding(meJson.roles, meJson.muddakirStaff ?? []);
            if (landing) { setRedirecting(true); router.replace(landing); return; }
            const sumRes = await fetch("/api/summary", { headers: auth });
            if (sumRes.ok) {
              const sumJson = (await sumRes.json()) as Summary;
              setSummary(sumJson);
              // homeFor: معلّم بلا حلقة + مدير مُدّكِر → مركز المدّكر (لا شاشة فارغة).
              const { redirect } = homeFor({
                roles: meJson.roles,
                muddakirStaff: meJson.muddakirStaff ?? [],
                teacherHasCircles: sumJson.meta?.teacherCircleCount !== undefined
                  ? sumJson.meta.teacherCircleCount > 0
                  : undefined,
              });
              if (redirect) { setRedirecting(true); router.replace(redirect); return; }
            }
          }
        }
      } catch {
        /* اللوحة إضافةٌ لا تُعطّل الصفحة إن فشلت */
      } finally {
        setReady(true);
      }
    })();
  }, [router]);

  // ── الزائر: واجهةٌ ترحيبيّة بلمسةٍ نبويّة (صفحة الزائر فقط — لا حالة المستخدم الداخل) ──
  if (!me) {
    return (
      <main dir="rtl" style={{ background: "linear-gradient(160deg, var(--login-bg-from), var(--login-bg-to))", minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text,
        position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(4), padding: sp(6) }}>
        <NabawiBackdrop />
        <img src="/png/logo.png" alt={BRAND} style={{ position: "relative", zIndex: 1, height: 96, width: "auto" }} />
        <Card style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: 440, textAlign: "center",
          border: `1px solid ${ui.color.goldLine}`, boxShadow: ui.shadowGold }}>
          <h1 style={{ fontSize: ui.text.xxl, fontWeight: 700, margin: 0 }}>منصّة {BRAND}</h1>
          <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", justifyContent: "center", marginTop: sp(5) }}>
            <Link href="/apply"><Button variant="primary">{tHome("applyBtn")}</Button></Link>
            <Link href="/login"><Button variant="ghost">{tHome("loginBtn")}</Button></Link>
          </div>
          {ready && <p style={{ fontSize: ui.text.xs, color: ui.color.muted, opacity: 0.8, marginTop: sp(4), marginBottom: 0 }}>{tHome("loginPrompt")}</p>}
        </Card>
      </main>
    );
  }

  // ── صاحب وظيفة المدّكر بلا دورٍ عامّ: شاشة تحويلٍ ريثما ينتقل إلى واجهة المدّكر ──
  if (redirecting) {
    return (
      <main dir="rtl" style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.muted, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p>{tHome("muddakirRedirect")}</p>
      </main>
    );
  }

  // ── الداخل: اللوحة بالشريط الجانبيّ + الملخّص ──
  return (
    <AppShell roles={me.roles} muddakirStaff={me.muddakirStaff} userName={me.name} activeHref="/" title={`مرحبًا، ${me.name}`}
      crumbs={[{ label: "الرئيسة" }]}>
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
  return (
    <Card style={{ overflow: "hidden", padding: 0, display: "flex", alignItems: "stretch", border: `1px solid ${ui.color.goldLine}`, marginBottom: sp(4) }}>
      <div style={{ flex: 1, padding: sp(5), display: "flex", flexDirection: "column", justifyContent: "center", gap: sp(2), minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: sp(2) }}>
          <BrandStar size={22} />
          <h2 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 700, color: ui.color.text }}>{tHome("greetingPrefix")}{name}</h2>
        </div>
        <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.base }}>{greeting}</p>
      </div>
      <img src="/brand/hero-rehal.webp" alt="" aria-hidden="true" loading="lazy"
        style={{ width: "36%", maxWidth: 300, objectFit: "cover", borderInlineStart: `1px solid ${ui.color.border}` }}
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
    </Card>
  );
}

// شريط «الخطوة التالية» — دعوةٌ واحدةٌ للإجراء (لا قائمة اختياراتٍ يحتار فيها).
function NextStepBanner({ step }: { step: NextStep }) {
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
