"use client";

import { useEffect, useState } from "react";
import { HASAD_AUTO_EVENTS, HASAD_COUNTERS, type HasadAutoEvent, type HasadSettings } from "@/lib/hasad-rating";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import s from "./hasad.module.css";

async function put(patch: Partial<HasadSettings>): Promise<HasadSettings | string | null> {
  const res = await apiFetch("/api/hasad/settings", { method: "PUT", body: patch }).catch(() => null);
  const j = (await res?.json().catch(() => null)) as (HasadSettings & { error?: string }) | null | undefined;
  return res?.ok && j ? j : j?.error ?? null;
}

/** متى يُجدوَل الحصاد التلقائيّ — يغيّره المدير ويراه غيره. */
export function AutoEventSelect({ settings, editable, onSaved }: { settings: HasadSettings; editable: boolean; onSaved: (s: HasadSettings) => void }) {
  const t = useT("hasad");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!editable) return <b className={s.pill}>{t(`event${settings.event}`)}</b>;
  const change = async (event: HasadAutoEvent) => {
    setBusy(true); setError(null);
    const r = await put({ event });
    setBusy(false);
    if (r && typeof r === "object") onSaved(r); else setError(r ?? t("failed"));
  };
  return (
    <>
      <select className={s.sel} aria-label={t("autoWhen")} value={settings.event} disabled={busy} onChange={(e) => void change(e.target.value as HasadAutoEvent)}>
        {HASAD_AUTO_EVENTS.map((e) => <option key={e} value={e}>{t(`event${e}`)}</option>)}
      </select>
      {error && <span className={c.error} role="alert" style={{ margin: 0 }}>{error}</span>}
    </>
  );
}

/** أوزان تقدير الأوجه وعتباته وعدد أوجه القرعة ⚙. */
export function SettingsDialog({ open, settings, onClose, onSaved }: { open: boolean; settings: HasadSettings; onClose: () => void; onSaved: (s: HasadSettings) => void }) {
  const t = useT("hasad");
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setV({ ...Object.fromEntries(HASAD_COUNTERS.map((k) => [k, String(settings.weights[k])])), ...Object.fromEntries(settings.max.map((m, i) => [`m${i}`, String(m)])), drawFaces: String(settings.drawFaces) });
  }, [open, settings]);

  const field = (key: string, label: string, step: string) => (
    <label key={key} className={c.field}>{label}
      <input type="number" min={0} step={step} dir="ltr" value={v[key] ?? ""} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </label>
  );
  const save = async () => {
    setBusy(true); setError(null);
    const r = await put({
      weights: Object.fromEntries(HASAD_COUNTERS.map((k) => [k, Number(v[k])])) as HasadSettings["weights"],
      max: [Number(v.m0), Number(v.m1), Number(v.m2)], drawFaces: Number(v.drawFaces),
    });
    setBusy(false);
    if (r && typeof r === "object") onSaved(r); else setError(r ?? t("failed"));
  };
  return (
    <Modal open={open} onClose={onClose} title={t("settings")} footer={<>
      <button type="button" className={c.btnPrimary} disabled={busy || Object.values(v).some((x) => x === "")} onClick={() => void save()}>{t("save")}</button>
      <button type="button" className={c.btn} onClick={onClose}>{t("cancel")}</button>
    </>}>
      <div className={c.form}>
        {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
        <p className={c.note}>{t("settingsNote")}</p>
        <div className={c.section}><h3>{t("weightsTitle")}</h3><div className={c.two}>{HASAD_COUNTERS.map((k) => field(k, t(`c${k}`), "0.25"))}</div></div>
        <div className={c.section}><h3>{t("limitsTitle")}</h3><div className={c.two}>{[0, 1, 2].map((i) => field(`m${i}`, t(`r${i}`), "0.25"))}</div></div>
        <div className={c.section}>{field("drawFaces", t("drawFaces"), "1")}</div>
      </div>
    </Modal>
  );
}
