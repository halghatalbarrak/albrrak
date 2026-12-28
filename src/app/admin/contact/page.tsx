"use client";

import { useEffect, useState, type FormEvent } from "react";

import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { localPhone } from "@/lib/phone";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

/** رقم التواصل الذي يظهر على صور النشر. */
export default function ContactPage() {
  const { me } = useMe();
  const t = useT("contact");
  const { data, state, retry } = useLoad<{ phone: string | null }>("/api/admin/contact");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (data) setValue(data.phone ? localPhone(data.phone) : ""); }, [data]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setNote(null);
    const res = await apiFetch("/api/admin/contact", { method: "PUT", body: { phone: value } }).catch(() => null);
    setBusy(false);
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setNote(res?.ok ? { ok: true, text: t("saved") } : { ok: false, text: j?.error ?? t("failed") });
    if (res?.ok) retry();
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/contact" title={t("title")} noHero>
      {!data ? (state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={200} />) : (
        <form className={c.card} style={{ maxWidth: 480 }} onSubmit={(e) => void save(e)}>
          <p className={c.sub} style={{ margin: 0 }}>{t("hint")}</p>
          <label className={c.field}>{t("phone")}<input type="tel" dir="ltr" inputMode="tel" maxLength={20} value={value} placeholder="05XXXXXXXX" onChange={(e) => setValue(e.target.value)} /></label>
          {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? c.note : c.error} style={{ margin: 0 }}>{note.text}</p>}
          <div className={c.acts}><button type="submit" className={c.btnPrimary} style={{ minHeight: 44 }} disabled={busy}>{t("save")}</button></div>
        </form>
      )}
    </AppShell>
  );
}
