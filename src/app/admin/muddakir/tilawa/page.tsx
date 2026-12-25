"use client";

// §١٣ — مُعين التسميع Tilawa (تجريبيّ).
// صفحة الإداريّ: تفعيل على مستوى البرنامج + اختيار حجم النموذج + تنزيله.
// الواجهة المُضافة للحافظ داخل شاشة يومه تأتي في PR التالي.

import { fill } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { useT } from "@/i18n/useT";
import { AppShell, Card, Button, Badge, ui, sp } from "@/components/ui";

type TierName = "full" | "lite";

interface AdminSettings {
  tilawaEnabled?: boolean;
  tilawaModelSize?: TierName;
}

interface AdminPayload {
  canManage: boolean;
  settings: AdminSettings;
}

async function getToken(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function TilawaPage() {
  const tp = useT("pages");
  const tMuddakir = useT("muddakir");
  const { me } = useMe();
  const [data, setData] = useState<AdminPayload | null>(null);
  const [status, setStatus] = useState<"loading" | "idle" | "error">("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [dlProgress, setDlProgress] = useState(0);
  const [modelReady, setModelReady] = useState(false);

  const load = useCallback(async () => {
    setStatus("loading");
    const t = await getToken();
    if (!t) { setStatus("error"); return; }
    const r = await fetch("/api/muddakir/admin", { headers: { authorization: `Bearer ${t}` } });
    if (!r.ok) { setStatus("error"); return; }
    const d = (await r.json()) as AdminPayload;
    setData(d);
    setStatus("idle");
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setSetting = useCallback(async (key: string, value: unknown) => {
    const t = await getToken();
    if (!t || !data?.canManage) return;
    const r = await fetch("/api/muddakir/admin", {
      method: "POST",
      headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "setting", key, value }),
    });
    if (r.ok) {
      setMsg(tp("saved"));
      void load();
      setTimeout(() => setMsg(null), 2500);
    }
  }, [data?.canManage, load, tp]);

  const downloadModel = useCallback(async () => {
    if (downloading) return;
    setDownloading(true);
    setDlProgress(0);
    setModelReady(false);
    try {
      // استيراد ديناميكيّ — يعمل في المتصفح فقط (ليس SSR).
      // بلا COOP/COEP: tilawa يستخدم numThreads=1 تلقائياً (بلا SharedArrayBuffer).
      const { createTilawa } = await import("@tilawa/core/web");
      const tier = (data?.settings.tilawaModelSize ?? "full") as TierName;
      await createTilawa({
        tier,
        onProgress: (p: { fraction: number }) => {
          setDlProgress(Math.round(p.fraction * 100));
        },
      });
      setModelReady(true);
    } catch {
      setMsg(tp("downloadFailed"));
    } finally {
      setDownloading(false);
    }
  }, [downloading, data?.settings.tilawaModelSize, tp]);

  if (!me || status === "loading") {
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p style={{ color: ui.color.muted }}>{tMuddakir("tilawaLoading")}</p>
      </main>
    );
  }

  const enabled = !!data?.settings?.tilawaEnabled;
  const tier: TierName = (data?.settings?.tilawaModelSize as TierName) ?? "full";
  const modelMB = tier === "full" ? 68 : 25;

  return (
    <AppShell roles={me.roles ?? []} muddakirStaff={me.muddakirStaff ?? []} userName={me.name}
      activeHref="/admin/muddakir/tathbit" title={tp("reciteHelper")}>
      <div style={{ maxWidth: 600, margin: "0 auto", padding: sp(4), display: "flex", flexDirection: "column", gap: sp(3) }}>

        <div>
          <h1 style={{ fontSize: ui.text.xl, fontWeight: 700, margin: 0 }}>{tMuddakir("tilawaTitle")}</h1>
          <p style={{ color: ui.color.muted, fontSize: ui.text.xs, margin: `${sp(1)} 0 0` }}>
            {tMuddakir("tilawaDesc")}
          </p>
        </div>

        {msg && <p style={{ color: msg.startsWith(tp("failedShort")) ? ui.color.danger : ui.color.success, fontSize: ui.text.xs, margin: 0 }}>{msg}</p>}
        {!data?.canManage && <p style={{ color: ui.color.muted, fontSize: ui.text.xs, margin: 0 }}>{tMuddakir("tilawaReadOnly")}</p>}

        {/* ── إعدادات البرنامج ── */}
        <Card style={{ padding: sp(3), display: "flex", flexDirection: "column", gap: sp(3) }}>
          <p style={{ fontWeight: 600, margin: 0 }}>{tMuddakir("tilawaSettingsTitle")}</p>

          <div style={{ display: "flex", alignItems: "center", gap: sp(2), flexWrap: "wrap" }}>
            <span style={{ fontSize: ui.text.xs }}>{tMuddakir("tilawaStatusLabel")}</span>
            <Badge color={enabled ? "green" : "gray"}>{enabled ? tp("enabledF") : tp("disabledF")}</Badge>
            {data?.canManage && (
              <Button size="sm" variant={enabled ? "danger" : "primary"} type="button"
                onClick={() => void setSetting("tilawaEnabled", !enabled)}>
                {enabled ? tp("turnOff") : tp("turnOn")}
              </Button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: sp(2), flexWrap: "wrap" }}>
            <span style={{ fontSize: ui.text.xs }}>{tMuddakir("tilawaModelSizeLabel")}</span>
            {data?.canManage ? (
              <>
                <Button size="sm" variant={tier === "full" ? "primary" : "ghost"} type="button"
                  onClick={() => void setSetting("tilawaModelSize", "full")}>
                  {tMuddakir("tilawaModelFull")}
                </Button>
                <Button size="sm" variant={tier === "lite" ? "primary" : "ghost"} type="button"
                  onClick={() => void setSetting("tilawaModelSize", "lite")}>
                  {tMuddakir("tilawaModelLite")}
                </Button>
              </>
            ) : (
              <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{tier === "full" ? tMuddakir("tilawaModelFull") : tMuddakir("tilawaModelLite")}</span>
            )}
          </div>
        </Card>

        {/* ── تنزيل النموذج (للاختبار) ── */}
        <Card style={{ padding: sp(3), display: "flex", flexDirection: "column", gap: sp(2) }}>
          <p style={{ fontWeight: 600, margin: 0 }}>{tMuddakir("tilawaDownloadTitle")}</p>
          <p style={{ fontSize: ui.text.xs, color: ui.color.muted, margin: 0 }}>
            {tMuddakir("tilawaDownloadHint")}{modelMB}{" "}{tp("megabytes")}
          </p>

          {!modelReady ? (
            <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
              <Button variant="primary" type="button" onClick={() => void downloadModel()} disabled={downloading}>
                {downloading ? fill(tp("downloading"), { p0: dlProgress }) : tp("downloadModel")}
              </Button>
              {downloading && (
                <div style={{ width: "100%", height: 6, background: ui.color.border, borderRadius: 3, overflow: "hidden" }}>
                  <div style={{ width: `${dlProgress}%`, height: "100%", background: ui.color.primary, transition: "width 0.4s ease" }} />
                </div>
              )}
            </div>
          ) : (
            <p style={{ color: ui.color.success, fontSize: ui.text.xs, margin: 0 }}>{tMuddakir("tilawaModelReady")}</p>
          )}
        </Card>

        {/* ── نسب النموذج (CC BY 4.0) ── */}
        <Card style={{ padding: sp(3), display: "flex", flexDirection: "column", gap: sp(1) }}>
          <p style={{ fontWeight: 600, margin: 0, fontSize: ui.text.xs }}>{tMuddakir("tilawaAttributionTitle")}</p>
          <p style={{ fontSize: ui.text.xs, color: ui.color.muted, margin: 0, lineHeight: 1.7 }}>
            {tp("tilawaWeights")}{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer"
              style={{ color: ui.color.primary }}>
              Creative Commons Attribution 4.0 (CC BY 4.0)
            </a>
            {" "}{tp("sourceIs")}{" "}
            <a href="https://tilawa.dev" target="_blank" rel="noopener noreferrer"
              style={{ color: ui.color.primary }}>
              tilawa.dev
            </a>
            {" "}{tp("tilawaCode")}
          </p>
        </Card>

      </div>
    </AppShell>
  );
}
