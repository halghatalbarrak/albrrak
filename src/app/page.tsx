"use client";
/* eslint-disable @next/next/no-img-element -- شعارٌ من public/ بأبعادٍ ثابتة؛ لا يحتاج next/image. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { homeFor } from "@/lib/home-for";
import { Button, Card, NabawiBackdrop, ui, sp } from "@/components/ui";
import { tHome } from "@/i18n/ar/home";

// الصفحة الرئيسة: للزائر واجهةٌ ترحيبيّة، وللداخل توجيهٌ فوريٌّ إلى صفحته حسب دوره.

const BRAND = "حلقات الشيخ محمد البراك";

interface Me { name: string; roles: string[]; muddakirStaff?: string[] }

export default function Home() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const { data: { session } } = await supabaseBrowser().auth.getSession();
        if (session) {
          const auth = { authorization: `Bearer ${session.access_token}` };
          const meRes = await fetch("/api/me", { headers: auth });
          if (meRes.ok) {
            const meJson = (await meRes.json()) as Me;
            setMe(meJson);
            const dest = homeFor({ roles: meJson.roles, muddakirStaff: meJson.muddakirStaff ?? [] });
            setRedirecting(true); router.replace(dest); return;
          }
        }
      } catch {
        /* لا بأس */
      } finally {
        setReady(true);
      }
    })();
  }, [router]);

  if (redirecting) {
    return (
      <main dir="rtl" style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.muted, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p>{tHome("muddakirRedirect")}</p>
      </main>
    );
  }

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
        {ready && !me && <p style={{ fontSize: ui.text.xs, color: ui.color.muted, opacity: 0.8, marginTop: sp(4), marginBottom: 0 }}>{tHome("loginPrompt")}</p>}
      </Card>
    </main>
  );
}
