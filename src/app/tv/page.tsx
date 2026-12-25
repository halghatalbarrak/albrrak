"use client";
/* eslint-disable @next/next/no-img-element -- رمز QR مُولَّد */

import { useCallback, useEffect, useRef, useState } from "react";

import { DisplayTv } from "@/components/display/DisplayTv";
import { ui } from "@/components/ui";
import { useT } from "@/i18n/useT";

const KEY = "albrrak.tv";
const POLL_MS = 5_000, RETRY_MS = 15_000;

// تلفاز البيت: يعرض رمز QR حتى يمسحه وليّ الأمر من جواله، ثمّ شاشة ابنه. وفكّ الربط يعيد الرمز.
export default function HomeTvPage() {
  const t = useT("homeScreen");
  const token = useRef<string | null>(null);
  const [mode, setMode] = useState<"start" | "pair" | "show">("start");
  const [qr, setQr] = useState<string | null>(null);

  const get = useCallback(() => fetch("/api/tv", { cache: "no-store", headers: token.current ? { "x-tv-token": token.current } : {} }), []);

  useEffect(() => {
    if (mode === "show") return;
    let alive = true, renewAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (mode === "start") try { token.current = localStorage.getItem(KEY); } catch { /* تلفازٌ بلا تخزين: يُربط في كلّ تشغيل */ }
    const run = async () => {
      let wait = POLL_MS;
      try {
        const res = token.current ? await get() : null;
        if (!alive) return;
        if (res?.status === 200) { setMode("show"); return; }
        if (res && res.status !== 204 && res.status !== 410) throw new Error(String(res.status));
        if (!res || res.status === 410 || Date.now() >= renewAt) {
          const made = await fetch("/api/tv", { method: "POST", headers: token.current ? { "x-tv-token": token.current } : {} });
          if (!made.ok) throw new Error(String(made.status));
          const j = (await made.json()) as { token: string; qr: string };
          if (!alive) return;
          token.current = j.token;
          try { localStorage.setItem(KEY, j.token); } catch { /* كما سبق */ }
          setQr(j.qr);
          renewAt = Date.now() + 9 * 60_000; // قبل انتهاء الرمز بدقيقة (ساعة التلفاز نفسها، فلا يضرّ خطؤها)
        }
      } catch { wait = RETRY_MS; }
      if (alive) timer = setTimeout(() => void run(), wait);
    };
    void run();
    return () => { alive = false; clearTimeout(timer); };
  }, [mode, get]);

  const load = useCallback(async () => {
    const res = await get();
    if (res.status === 410 || res.status === 204) { setQr(null); setMode("pair"); throw new Error("unlinked"); }
    return res;
  }, [get]);
  if (mode === "show") return <DisplayTv load={load} />;

  return (
    <main style={{ minHeight: "100vh", boxSizing: "border-box", padding: "4vh 5vw", background: "var(--color-sidebar, #1d1138)", color: ui.color.sidebarText, fontFamily: ui.font, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "5vw" }}>
      <div style={{ width: "min(56vh, 80vw)", height: "min(56vh, 80vw)", background: "#fff", borderRadius: 24, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {qr ? <img src={qr} alt={t("tvQr")} data-testid="tv-qr" style={{ width: "100%", height: "100%" }} /> : <span role="status" style={{ color: "#333" }}>{t("tvWait")}</span>}
      </div>
      <div style={{ maxWidth: 620, flex: "1 1 300px" }}>
        <h1 style={{ margin: "0 0 3vh", fontSize: "max(26px, 5vh)" }}>{t("tvTitle")}</h1>
        <ol style={{ margin: 0, paddingInlineStart: "1.4em", listStyle: "decimal", fontSize: "max(18px, 3.2vh)", lineHeight: 1.9 }}>
          <li>{t("tvStep1")}</li><li>{t("tvStep2")}</li><li>{t("tvStep3")}</li>
        </ol>
      </div>
    </main>
  );
}
