"use client";

import { useCallback, useEffect, useState } from "react";

import { Journey } from "@/components/Journey";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Button, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";
import type { JourneyView } from "@/server/gamification/journey";

// صفحة رحلة الطالب (ل٥، §٦): الخريطة لكل برنامج، والسلسلة، والنقاط، والأوسمة، ورسائل التحفيز.
// عرضٌ فقط؛ النصوص من i18n. لحظةُ منحٍ احتفاليّة عند وسامٍ جديد.

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function JourneyPage() {
  const { me } = useMe();
  const t = useT("gamification");
  const [data, setData] = useState<JourneyView | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error" | "unauth" | "notstudent">("idle");

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const tok = await token();
      if (!tok) { setStatus("unauth"); return; }
      const res = await fetch("/api/me/journey", { headers: { authorization: `Bearer ${tok}` } });
      if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
      if (!res.ok) { setStatus("error"); return; }
      const j = (await res.json()) as JourneyView | null;
      if (!j) { setStatus("notstudent"); return; }
      setData(j); setStatus("ready");
    } catch { setStatus("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const body = () => {
    if (status === "loading") return <p style={{ color: ui.color.muted }}>{t("journeyLoading")}</p>;
    if (status === "notstudent") return <p style={{ color: ui.color.muted }}>{t("journeyNotStudent")}</p>;
    if (status === "error") return <p style={{ color: ui.color.danger }}>{t("journeyErrLoad")} <Button variant="ghost" size="sm" onClick={() => void load()}>{t("journeyRetry")}</Button></p>;
    if (status !== "ready" || !data) return null;
    return <Journey data={data} studentId="me" reports="/me" />;
  };

  if (status === "unauth")
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}>
        <p>{t("journeyNeedLogin")}</p><a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{t("journeyLogin")}</a>
      </main>
    );

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/me/journey"
      title={t("journeyTitle")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("journeyTitle") }]}>
      {body()}
    </AppShell>
  );
}
