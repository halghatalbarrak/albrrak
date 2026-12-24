"use client";

import { useEffect, useState } from "react";

import type { HafizPosition } from "@/server/muddakir-position";
import { apiFetch } from "@/lib/api-fetch";
import { arNum, formatAyah } from "@/lib/format";
import { fullDate } from "@/lib/ui-format";
import { makkahDayDate } from "@/lib/muddakir";
import { surahName } from "@/lib/surah-names";
import { Button, Input, Modal, Select, ui, sp } from "@/components/ui";
import { faceCount, positionMoved, stageLabel, tMuddakir as t } from "@/i18n/ar/muddakir";

const toDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, "").slice(0, 3);
const muted: React.CSSProperties = { margin: 0, color: ui.color.muted, fontSize: ui.text.xs, lineHeight: 1.7 };

/** «تعديل موضع الحافظ»: اختيار الوجه، ثمّ تأكيدٌ يعرض القديم والجديد. */
export function PositionDialog({ hafiz, onClose, onSaved }: { hafiz: { studentId: string; name: string }; onClose: () => void; onSaved: (msg: string) => void }) {
  const [pos, setPos] = useState<HafizPosition | null>(null);
  const [text, setText] = useState("");
  const [certify, setCertify] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await apiFetch(`/api/muddakir/position?studentId=${encodeURIComponent(hafiz.studentId)}`).catch(() => null);
      const j = (await res?.json().catch(() => null)) as (HafizPosition & { error?: string }) | null;
      if (!live) return;
      if (!res?.ok || !j) { setError(j?.error ?? t("loadFailed")); return; }
      setPos(j);
      setText(String(Math.min(604, j.page)));
    })();
    return () => { live = false; };
  }, [hafiz.studentId]);

  const page = Number(text);
  const valid = !!pos && page >= 1 && page <= 604;
  const stageOf = (p: number) => pos?.stages.find((s) => p >= s.startPage && p <= s.endPage)?.stage ?? null;
  const describe = (p: number) => {
    const f = pos?.faces.find((x) => x.page === p);
    if (!f) return t("positionAllDone");
    return `${t("face")} ${arNum(p)} · ${formatAyah(f.fromSurah, f.fromAyah, f.toSurah, f.toAyah)} · ${stageLabel(stageOf(p) ?? 1)}`;
  };
  const toCertify = valid ? Array.from({ length: (stageOf(page) ?? 1) - 1 }, (_, i) => i + 1).filter((s) => !pos.passedStages.includes(s)) : [];
  const certifying = certify && toCertify.length > 0;
  const unchanged = valid && page === pos.page && !certifying;

  const save = async () => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/muddakir/position", {
      method: "POST", body: { studentId: hafiz.studentId, page, certifyPrevious: certifying },
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onSaved(positionMoved(hafiz.name, page)); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("genericError"));
  };

  const box = (label: string, value: string, strong = false) => (
    <div style={{ background: ui.color.soft, borderRadius: ui.radius.md, padding: sp(3), border: `1px solid ${strong ? ui.color.primary : ui.color.border}` }}>
      <p style={muted}>{label}</p>
      <p style={{ margin: 0, fontWeight: 700, lineHeight: 1.7 }}>{value}</p>
    </div>
  );

  return (
    <Modal open onClose={onClose} title={t("positionEdit")}>
      <div style={{ display: "flex", flexDirection: "column", gap: sp(3), color: ui.color.text }}>
        <strong>{hafiz.name}</strong>
        {error && <p role="alert" style={{ margin: 0, color: ui.color.danger, fontSize: ui.text.xs }}>{error}</p>}
        {!pos && !error && <p style={muted}>{t("loading")}</p>}
        {pos && !confirming && (
          <>
            {box(t("positionNow"), describe(pos.page))}
            {pos.last && <p style={muted}>{t("positionLast")}: {arNum(pos.last.from)} ← {arNum(pos.last.to)} · {pos.last.by} · {fullDate(makkahDayDate(new Date(pos.last.at)), "ar").hijri}</p>}
            <label>
              <span style={muted}>{t("positionSurah")}</span>
              <Select value="" onChange={(e) => { const s = Number(e.target.value); const f = pos.faces.find((x) => x.toSurah >= s); if (f) setText(String(f.page)); }}>
                <option value="">— {t("positionSurah")} —</option>
                {Array.from({ length: 114 }, (_, i) => i + 1).map((s) => <option key={s} value={s}>{surahName(s)}</option>)}
              </Select>
            </label>
            <label>
              <span style={muted}>{t("positionPick")}</span>
              <Input inputMode="numeric" value={text ? arNum(Number(text)) : ""} onChange={(e) => setText(toDigits(e.target.value))} />
            </label>
            <div data-testid="position-new" aria-live="polite">{valid ? box(t("positionNew"), describe(page), true) : <p style={{ ...muted, color: ui.color.danger }}>{t("positionRange")}</p>}</div>
            {toCertify.length > 0 && (
              <label style={{ display: "flex", gap: sp(2), alignItems: "center", minHeight: 44, cursor: "pointer" }}>
                <input type="checkbox" checked={certify} onChange={(e) => setCertify(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} />
                <span>{t("positionCertify")} ({toCertify.map((s) => arNum(s)).join("، ")})</span>
              </label>
            )}
            <Button type="button" disabled={!valid || unchanged} onClick={() => setConfirming(true)}>{t("positionNext")}</Button>
          </>
        )}
        {pos && confirming && (
          <>
            {box(t("positionOld"), describe(pos.page))}
            {box(t("positionNew"), describe(page), true)}
            <p style={muted}>
              {page > pos.page && <>{t("positionForward")} ({faceCount(page - pos.page)}).</>}
              {page < pos.page && <>{t("positionBack")} ({faceCount(pos.page - page)}). {t("positionKept")}</>}
              {certifying && <><br />{t("positionCertify")}: {toCertify.map((s) => arNum(s)).join("، ")}.</>}
            </p>
            <Button type="button" disabled={busy} onClick={() => void save()}>{busy ? t("loading") : t("positionConfirm")}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>{t("positionBackBtn")}</Button>
          </>
        )}
      </div>
    </Modal>
  );
}
