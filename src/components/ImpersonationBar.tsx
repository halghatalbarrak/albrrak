"use client";

import { useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { ui } from "@/components/ui";

// ═══════════════ شريط الانتحال / المعاينة (الضمان ٣) ═══════════════
//
// شريطٌ ثابتٌ في أعلى **كلّ الشاشات** أثناء الانتحال أو المعاينة — واضحٌ لا يُفوَّت.
// المعاينة (ro=1): للقراءة فقط — شريطٌ أزرق بزرّ إنهاء.
// الانتحال الكامل (TECH_ADMIN): أزرار أفعالٍ تُنفَّذ باسم المنتحَل — شريطٌ برتقالي.

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export function ImpersonationBar() {
  const [name, setName] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const t = await token();
        if (!t) return;
        const res = await fetch("/api/me", { headers: { authorization: `Bearer ${t}` } });
        if (!res.ok) return;
        const me = (await res.json()) as { name: string; impersonating?: boolean; previewMode?: boolean };
        if (me.impersonating) {
          setName(me.name);
          setPreview(!!me.previewMode);
        }
      } catch { /* الشريط لا يُعطّل الصفحة */ }
    })();
  }, []);

  async function stop() {
    setBusy(true);
    try {
      const t = await token();
      await fetch("/api/impersonate/stop", { method: "POST", headers: t ? { authorization: `Bearer ${t}` } : {} });
    } finally {
      window.location.href = "/";
    }
  }

  if (!name) return null;

  const bg = preview ? ui.color.preview : ui.color.impersonation;
  const fg = preview ? ui.color.onImpersonation : ui.color.onImpersonation;
  const label = preview
    ? `🔍 معاينة — للقراءة فقط | تتصفّح كـ«${name}»`
    : `👁️ أنت تتصفّح كـ«${name}» — الأفعال تُنفَّذ باسمه (موثّقةٌ باسمك).`;
  const btnLabel = preview ? "إنهاء المعاينة" : "العودة لحسابك";

  return (
    <>
      <div style={{
        position: "fixed", insetInlineStart: 0, insetInlineEnd: 0, top: 0, zIndex: 9999,
        background: bg, color: fg, padding: "8px 16px",
        display: "flex", alignItems: "center", justifyContent: "center", gap: 16, flexWrap: "wrap",
        fontFamily: "inherit", fontSize: 14, fontWeight: 600, boxShadow: ui.shadowElevated,
      }}>
        <span>{label}</span>
        <button onClick={() => void stop()} disabled={busy}
          style={{ background: fg, color: bg, border: "none", borderRadius: 6, padding: "4px 12px", fontWeight: 700, cursor: "pointer" }}>
          {busy ? "…" : btnLabel}
        </button>
      </div>
      <div aria-hidden style={{ height: 40 }} />
    </>
  );
}
