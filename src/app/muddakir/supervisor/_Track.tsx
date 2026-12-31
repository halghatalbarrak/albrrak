"use client";

import Link from "next/link";
import { useState } from "react";

import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { trackKey } from "@/lib/muddakir-track-key";
import { fill } from "@/lib/ui-format";

/** طلب الحافظ تغيير مساره: المشرف يكتب رأيه، والمدير يبتّ من صفحة الطلبات. */
export function TrackOpinion({ studentId, request, decides }: { studentId: string; request: { track: number; opinion: string | null }; decides: boolean }) {
  const t = useT("muddakirNotices"), tm = useT("muddakir");
  const [text, setText] = useState(request.opinion ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const save = async () => {
    setBusy(true); setMsg(null);
    const res = await apiFetch("/api/muddakir/track", { method: "POST", body: { action: "opinion", studentId, text } }).catch(() => null);
    setBusy(false);
    setMsg(res?.ok ? { text: t("opinionSaved") } : { text: ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("failed"), bad: true });
  };
  return (
    <section className={c.card} data-testid="track-opinion">
      <b>{fill(t("asks"), { track: tm(trackKey(request.track)) })}</b>
      {decides ? <div><Link className={c.btnPrimary} href="/admin/muddakir/requests">{t("open")}</Link></div> : (
        <>
          <label className={c.field}>{t("myOpinion")}<textarea maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <span className={c.sub}>{t("myOpinionNote")}</span>
          <div><button type="button" className={c.btnPrimary} disabled={busy || text.trim() === (request.opinion ?? "")} onClick={() => void save()}>{t("saveOpinion")}</button></div>
          {msg && <p role={msg.bad ? "alert" : "status"} className={msg.bad ? c.error : c.note}>{msg.text}</p>}
        </>
      )}
    </section>
  );
}
