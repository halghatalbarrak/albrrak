"use client";

import { useEffect, useState } from "react";
import { EMERGENCY_DELEGATES, type EmergencyDelegate, type HasadSettings } from "@/lib/hasad-rating";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";

/** إعدادات الحصاد ⚙: خصم المحاولة الثالثة، وأوجه القرعة، ومن توكله الإدارة بالحصاد الطارئ. */
export function SettingsDialog({ open, settings, delegates, onClose, onSaved }: {
  open: boolean; settings: HasadSettings; delegates: EmergencyDelegate[]; onClose: () => void; onSaved: () => void;
}) {
  const t = useT("hasad");
  const [penalty, setPenalty] = useState("");
  const [faces, setFaces] = useState("");
  const [who, setWho] = useState<EmergencyDelegate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null); setPenalty(String(settings.failPenalty)); setFaces(String(settings.drawFaces)); setWho(delegates);
  }, [open, settings, delegates]);

  const save = async () => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/hasad/settings", { method: "PUT", body: { failPenalty: Number(penalty), drawFaces: Number(faces), delegates: who } }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onSaved(); return; }
    setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("failed"));
  };
  return (
    <Modal open={open} onClose={onClose} title={t("settings")} footer={<>
      <button type="button" className={c.btnPrimary} disabled={busy || !penalty || !faces} onClick={() => void save()}>{t("save")}</button>
      <button type="button" className={c.btn} onClick={onClose}>{t("cancel")}</button>
    </>}>
      <div className={c.form}>
        {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
        <label className={c.field}>{t("penalty")}<input type="number" min={0} max={100_000} step={50} dir="ltr" value={penalty} onChange={(e) => setPenalty(e.target.value)} /></label>
        <p className={c.note}>{t("penaltyNote")}</p>
        <label className={c.field}>{t("drawFaces")}<input type="number" min={1} max={20} dir="ltr" value={faces} onChange={(e) => setFaces(e.target.value)} /></label>
        <fieldset className={c.field} style={{ border: 0, margin: 0, padding: 0 }}><legend>{t("delegates")}</legend>
          {EMERGENCY_DELEGATES.map((r) => (
            <label key={r} className={c.check} style={{ minHeight: 44 }}><input type="checkbox" checked={who.includes(r)} onChange={(e) => setWho(e.target.checked ? [...who, r] : who.filter((x) => x !== r))} />{t(`delegate${r}`)}</label>
          ))}
        </fieldset>
      </div>
    </Modal>
  );
}
