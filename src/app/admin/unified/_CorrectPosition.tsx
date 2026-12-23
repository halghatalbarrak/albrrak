"use client";

import { useEffect, useState } from "react";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { rangeText } from "./_lib";
import { AyahSelect, maxAyah, SurahSelect } from "./_SurahAyahSelect";
import type { PostFn } from "./_types";
import c from "./unified.module.css";

type Reason = "INPUT_ERROR" | "LEVEL_TEST" | "OTHER";
type Unit = { startSurah: number; startAyah: number; endSurah: number; endAyah: number };

/** تصحيح موضع طالب (للمشرف العام ومدير الحلقات): آخر ما أتقنه، مع معاينة مقرّر اليوم. */
export function CorrectPosition({ studentId, post }: { studentId: string; post: PostFn }) {
  const t = useT("unified");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ surah: 78, ayah: 10, reason: "INPUT_ERROR" as Reason, note: "" });
  const [preview, setPreview] = useState<Unit | null | "loading">("loading");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPreview("loading");
    let live = true;
    void (async () => {
      const res = await apiFetch(`/api/students/${studentId}/position-preview?toSurah=${form.surah}&toAyah=${form.ayah}`).catch(() => null);
      // المعاينة اختياريّة — تعذّرها لا يعطّل النموذج.
      if (live && res?.ok) setPreview(((await res.json()) as { unit: Unit | null }).unit);
    })();
    return () => { live = false; };
  }, [open, studentId, form.surah, form.ayah]);

  if (!open) return <div><button type="button" className={c.btn} data-testid="btn-correct-position" onClick={() => setOpen(true)}>{t("fixPosition")}</button></div>;

  const submit = async () => {
    if (form.reason === "OTHER" && !form.note.trim()) { setError(t("fixNoteRequired")); return; }
    setError(null);
    setSaving(true);
    const r = await post(
      `/api/students/${studentId}/position-correction`,
      { fromSurah: form.surah, fromAyah: 1, toSurah: form.surah, toAyah: form.ayah, reason: form.reason, reasonNote: form.note || undefined },
      t("fixDone"), studentId,
    );
    setSaving(false);
    if (r.ok) setOpen(false);
    else setError(r.error ?? t("saveFailed"));
  };

  return (
    <div className={c.fixBox}>
      <b>{t("fixPosition")}</b>
      <div className={c.tries}>
        <span>{t("fixLast")}</span>
        <SurahSelect value={form.surah} onChange={(v) => setForm((f) => ({ ...f, surah: v, ayah: Math.min(f.ayah, maxAyah(v)) }))} />
        <span>{t("ayah")}</span>
        <AyahSelect surah={form.surah} value={form.ayah} onChange={(v) => setForm((f) => ({ ...f, ayah: v }))} />
      </div>
      <p className={c.notice} data-testid="correction-preview">
        {preview === "loading" ? t("fixPreviewLoading") : preview === null ? t("fixPreviewNone") : (
          <>{t("fixPreview")} <bdi>{rangeText([{ fromSurah: preview.startSurah, fromAyah: preview.startAyah, toSurah: preview.endSurah, toAyah: preview.endAyah }], locale)}</bdi></>
        )}
      </p>
      <label className={c.tries}>
        <span>{t("reason")}</span>
        <select value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value as Reason }))}>
          {(["INPUT_ERROR", "LEVEL_TEST", "OTHER"] as const).map((r) => <option key={r} value={r}>{t(`reason${r}`)}</option>)}
        </select>
      </label>
      {form.reason === "OTHER" && <input className={c.search} placeholder={t("reasonNote")} aria-label={t("reasonNote")} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />}
      {error && <p className={c.error}>{error}</p>}
      <div className={c.acts}>
        <button type="button" className={c.btnPrimary} disabled={saving} data-testid="btn-correct-position-submit" onClick={() => void submit()}>{t(saving ? "saving" : "fixSubmit")}</button>
        <button type="button" className={c.btn} onClick={() => setOpen(false)}>{t("cancel")}</button>
      </div>
    </div>
  );
}
