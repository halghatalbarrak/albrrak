"use client";

import { useState, type FormEvent } from "react";

import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import s from "./needs.module.css";

/** «تواصل مع الإدارة»: رسالةٌ تصل المدير. */
export function ContactButton() {
  const t = useT("needs");
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await apiFetch("/api/needs/contact", { method: "POST", body: { body } }).catch(() => null);
    setBusy(false);
    if (res?.ok) { setSent(true); setOpen(false); setBody(""); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
  };
  return (
    <>
      <button type="button" className={s.contact} onClick={() => { setSent(false); setError(null); setOpen(true); }}>{t("contact")}</button>
      {sent && <p role="status" className={c.note}>{t("sent")}</p>}
      <Modal open={open} onClose={() => setOpen(false)} title={t("contact")}>
        <form className={c.form} onSubmit={(e) => void send(e)}>
          <label className={c.field}>{t("message")}<textarea required maxLength={1000} rows={5} value={body} placeholder={t("messageHint")} onChange={(e) => setBody(e.target.value)} /></label>
          {error && <p role="alert" className={c.error} style={{ margin: 0 }}>{error}</p>}
          <button type="submit" className={c.btnPrimary} style={{ minHeight: 48 }} disabled={busy || !body.trim()}>{t("send")}</button>
        </form>
      </Modal>
    </>
  );
}
