"use client";
/* eslint-disable @next/next/no-img-element -- شعارٌ من public/ بأبعادٍ ثابتة؛ لا يحتاج next/image. */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { resumeSession } from "@/lib/resume-session";
import { TV_PAIR_PAGE, heldPair } from "@/lib/tv-pair";
import { emailVariants } from "@/lib/phone";
import { Button, Card, Field, inputStyle, NabawiBackdrop, PasswordInput, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";

/** من مسح رمز تلفازه قبل الدخول يعود إلى إكمال الربط. */
const landing = (href: string) => (heldPair() ? TV_PAIR_PAGE : href);

export default function LoginPage() {
  const t = useT("login");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"resuming" | "offline" | "form">("resuming");

  // من له جلسةٌ صالحة يدخل صفحته، ولا يظهر له النموذج.
  const resume = useCallback(async () => {
    const r = await resumeSession();
    if (r.kind === "home") window.location.replace(landing(r.href));
    else setState(r.kind === "offline" ? "offline" : "form");
  }, []);
  useEffect(() => { void resume(); }, [resume]);
  useEffect(() => {
    if (state !== "offline") return;
    const again = () => { if (!document.hidden) void resume(); };
    const id = setInterval(again, 4000);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(id); window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [state, resume]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      // الصيغة الموحّدة أوّلاً (الحسابات الجديدة)، ثمّ القديمة — فيُقبل الرقم كيفما كُتب.
      const sb = supabaseBrowser();
      let signedIn = false;
      for (const email of emailVariants(phone)) {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (!error && data.session) { signedIn = true; break; }
      }
      if (signedIn) {
        const r = await resumeSession();
        window.location.replace(landing(r.kind === "home" ? r.href : "/"));
      } else {
        setErr(t("errSignIn"));
      }
    } catch {
      setErr(t("errConnect"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ background: "linear-gradient(160deg, var(--login-bg-from), var(--login-bg-to))", minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text,
      position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(4), padding: sp(4) }}>
      <NabawiBackdrop />
      {/* المحتوى فوق الطبقة الزخرفيّة */}
      <Link href="/" aria-label={t("brand")} style={{ position: "relative", zIndex: 1 }}><img src="/png/logo.png" alt={t("brand")} style={{ height: 140, width: "auto" }} /></Link>
      {state !== "form" && (
        <div role="status" style={{ position: "relative", zIndex: 1, textAlign: "center" }}>
          <p>{t(state)}</p>
          {state === "offline" && <Button onClick={() => void resume()}>{t("retry")}</Button>}
        </div>
      )}
      {state === "form" && <Card style={{ position: "relative", zIndex: 1, width: "100%", maxWidth: 400,
        border: `1px solid ${ui.color.goldLine}`, boxShadow: `${ui.shadowGold}` }}>
        <h1 style={{ fontSize: ui.text.xl, fontWeight: 700, marginTop: 0, marginBottom: sp(4) }}>{t("title")}</h1>
        <form onSubmit={onSubmit}>
          <Field label={t("fieldPhone")}>
            <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" required />
          </Field>
          <Field label={t("fieldPassword")}>
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required
              showLabel={t("pwShow")} hideLabel={t("pwHide")} />
          </Field>
          {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>}
          <Button type="submit" disabled={busy} style={{ width: "100%", marginTop: sp(2) }}>
            {busy ? t("submitting") : t("submit")}
          </Button>
        </form>
      </Card>}
      <Link hidden={state !== "form"} href="/apply" style={{ position: "relative", zIndex: 1, fontSize: ui.text.xs, color: ui.color.muted }}>{t("applyLink")}</Link>
    </main>
  );
}
