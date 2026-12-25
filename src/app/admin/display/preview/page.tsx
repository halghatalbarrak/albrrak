"use client";

import { useCallback, useEffect, useState } from "react";

import { DisplayTv } from "@/components/display/DisplayTv";
import { ui } from "@/components/ui";
import { Arrow } from "@/components/ui/Arrow";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";

const BAR = 60;

/** استعراض الشاشة كما ستظهر على التلفاز (16:9). قراءةٌ فقط: لا يغيّر المعروض في المسجد. */
export default function DisplayPreviewPage() {
  const t = useT("display");
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const fit = () => {
      const width = Math.min(window.innerWidth, ((window.innerHeight - BAR) * 16) / 9);
      setSize({ width, height: (width * 9) / 16 });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const load = useCallback(() => {
    const q = new URLSearchParams(window.location.search);
    return apiFetch(`/api/admin/display/preview?${new URLSearchParams({ screenId: q.get("screen") ?? "", what: q.get("what") ?? "NOW", year: q.get("year") ?? "" })}`);
  }, []);
  const back = () => { if (window.history.length > 1) window.history.back(); else window.location.assign("/admin/display"); };
  return (
    <div style={{ minHeight: "100dvh", background: "#000", color: "#fff", fontFamily: ui.font, display: "flex", flexDirection: "column" }}>
      <div style={{ height: BAR, flex: "none", display: "flex", alignItems: "center", gap: 12, padding: "0 12px" }}>
        <button type="button" onClick={back} style={{ minHeight: 44, padding: "0 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,.4)", background: "transparent", color: "#fff", font: "inherit", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}><Arrow back /> {t("previewBack")}</button>
        <span style={{ fontSize: ui.text.xs }}>{t("previewNote")}</span>
      </div>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>{size && <DisplayTv load={load} live={false} stage={size} />}</div>
    </div>
  );
}
