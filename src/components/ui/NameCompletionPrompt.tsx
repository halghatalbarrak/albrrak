"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useT } from "@/i18n/useT";
import { Modal, Button, ui, sp } from ".";

const SKIP_KEY = "albrrak.name-prompt-skipped";

const inputStyle: React.CSSProperties = {
  padding: `${sp(2)} ${sp(3)}`, borderRadius: 6, border: `1px solid ${ui.color.border}`,
  fontSize: ui.text.base, background: ui.color.surface, color: ui.color.text, width: "100%",
};

export function NameCompletionPrompt({ currentName }: { currentName: string }) {
  const tp = useT("pages");
  const t = useT("users");
  const needsName = !currentName.trim() || currentName.trim() === tp("guardian");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!needsName) return;
    try { if (localStorage.getItem(SKIP_KEY)) return; } catch { /* لا بأس */ }
    setOpen(true);
  }, [needsName]);

  async function save() {
    const v = name.trim();
    if (!v) return;
    setSaving(true);
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    if (session) {
      await fetch("/api/admin/users/" + session.user.id, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ name: v }),
      }).catch(() => { /* لا بأس — يُكرر عند الدخول التالي */ });
    }
    setSaving(false);
    setOpen(false);
    window.location.reload();
  }

  function skip() {
    try { localStorage.setItem(SKIP_KEY, "1"); } catch { /* لا بأس */ }
    setOpen(false);
  }

  if (!open || !needsName) return null; // وصل الاسم بعد التحميل
  return (
    <Modal open title={t("namePromptTitle")} onClose={skip}
      footer={
        <>
          <Button disabled={saving || !name.trim()} onClick={() => void save()}>{saving ? "…" : t("namePromptSave")}</Button>
          <Button variant="ghost" disabled={saving} onClick={skip}>{t("namePromptSkip")}</Button>
        </>
      }>
      <p style={{ margin: `0 0 ${sp(3)}`, fontSize: ui.text.base }}>{t("namePromptBody")}</p>
      <label style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
        <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("namePromptLabel")}</span>
        <input
          style={inputStyle}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
          autoFocus
          placeholder={tp("asOnId")}
        />
      </label>
    </Modal>
  );
}
