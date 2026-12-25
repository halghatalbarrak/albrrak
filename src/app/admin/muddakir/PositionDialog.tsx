"use client";

import { Arrow } from "@/components/ui/Arrow";
import { useFormat } from "@/i18n/useFormat";
import { useEffect, useState } from "react";

import type { HafizPosition } from "@/server/muddakir-position";
import { apiFetch } from "@/lib/api-fetch";
import { arNum } from "@/lib/format";
import { fullDate } from "@/lib/ui-format";
import { isWhole, makkahDayDate, pagesOf, stageSequence } from "@/lib/muddakir";
import { Button, Modal, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMuddakirText } from "@/i18n/useMuddakirText";
import { directionKey, muted, newDraft, PositionEditor, PositionSummary, resolveDraft, stageOf, useDescribeSpan, type PositionDraft } from "./PositionEditor";

/** «تعديل موضع الحافظ»: المحفوظ والاتجاه وبداية الجديد، ثمّ خلاصةٌ قبل الحفظ. */
export function PositionDialog({ hafiz, onClose, onSaved }: { hafiz: { studentId: string; name: string }; onClose: () => void; onSaved: (msg: string) => void }) {
  const { comma } = useFormat();
  const describeSpan = useDescribeSpan();
  const t = useT("muddakir");
  const { faceCount, positionMoved, stageLabel } = useMuddakirText();
  const [pos, setPos] = useState<HafizPosition | null>(null);
  const [draft, setDraft] = useState<PositionDraft | null>(null);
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
      setDraft(newDraft(j.memorized, j.fromNas, j.page > 604 ? null : j.page, j));
    })();
    return () => { live = false; };
  }, [hafiz.studentId, t]);

  const describe = (p: number) => (p > 604 || !pos ? t("positionAllDone") : `${describeSpan(pos, p, p)} · ${stageLabel(stageOf(pos, p))}`);
  const choice = pos && draft ? resolveDraft(pos, draft) : null;
  const fromNas = draft?.fromNas ?? false, page = choice?.page ?? 0;
  const had = new Set(pos ? pagesOf(pos.memorized) : []);
  const gained = [...(choice?.done ?? [])].filter((p) => !had.has(p)).length, returned = [...had].filter((p) => !choice?.done.has(p)).length;
  const toCertify = pos && choice ? stageSequence(pos.stages, fromNas).filter((s) => isWhole(s, choice.done) && !pos.passedStages.includes(s.stage)).map((s) => s.stage) : [];
  const certifying = certify && toCertify.length > 0;
  const unchanged = !!pos && page === pos.page && fromNas === pos.fromNas && !gained && !returned && !certifying;

  const save = async () => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/muddakir/position", {
      method: "POST", body: { studentId: hafiz.studentId, page, certifyPrevious: certifying, fromNas, memorized: choice?.ranges ?? [] },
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
        {pos && draft && !confirming && (
          <>
            {box(t("positionNow"), `${describe(pos.page)} · ${t(directionKey(pos.fromNas))}`)}
            {pos.last && <p style={muted}>{t("positionLast")}: {arNum(pos.last.from)} <Arrow /> {arNum(pos.last.to)} · {pos.last.by} · {fullDate(makkahDayDate(new Date(pos.last.at)), "ar").hijri}</p>}
            <PositionEditor map={pos} draft={draft} onChange={setDraft} />
            {toCertify.length > 0 && (
              <label style={{ display: "flex", gap: sp(2), alignItems: "center", minHeight: 44, cursor: "pointer" }}>
                <input type="checkbox" checked={certify} onChange={(e) => setCertify(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} />
                <span>{t("positionCertify")} ({toCertify.map((s) => arNum(s)).join(comma)})</span>
              </label>
            )}
            <Button type="button" disabled={!!choice?.problem || unchanged} onClick={() => setConfirming(true)}>{t("positionNext")}</Button>
          </>
        )}
        {pos && choice && confirming && (
          <>
            {box(t("positionOld"), `${describe(pos.page)} · ${t(directionKey(pos.fromNas))}`)}
            {box(t("positionNew"), `${describe(page)} · ${t(directionKey(fromNas))}`, true)}
            <PositionSummary map={pos} choice={choice} />
            <p style={muted}>
              {gained > 0 && <>{t("positionForward")}: {faceCount(gained)}. </>}
              {returned > 0 && <>{t("positionBack")}: {faceCount(returned)}. {t("positionKept")}</>}
              {certifying && <><br />{t("positionCertify")}: {toCertify.map((s) => arNum(s)).join(comma)}.</>}
            </p>
            <Button type="button" disabled={busy} onClick={() => void save()}>{busy ? t("loading") : t("positionConfirm")}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>{t("positionBackBtn")}</Button>
          </>
        )}
      </div>
    </Modal>
  );
}
