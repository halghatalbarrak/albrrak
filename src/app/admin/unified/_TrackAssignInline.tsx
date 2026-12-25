"use client";

import { useDataText } from "@/i18n/useDataText";
import { useEffect, useRef, useState } from "react";
import { Button, Input, sp, ui } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import type { PostFn, TrackOption } from "./_types";

export function TrackAssignInline({ studentId, post }: { studentId: string; post: PostFn }) {
  const td = useDataText();
  const t = useT("unified");
  const [tracks, setTracks] = useState<TrackOption[]>([]);
  const [suggestedId, setSuggestedId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    void (async () => {
      const res = await apiFetch(`/api/students/${studentId}/track-suggestion`);
      if (res.ok) {
        const j = (await res.json()) as { suggestedTrackId: string | null; availableTracks: TrackOption[] };
        setTracks(j.availableTracks);
        setSuggestedId(j.suggestedTrackId);
        setSelectedId(j.suggestedTrackId ?? j.availableTracks[0]?.id ?? "");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, studentId]);

  const save = () => {
    if (!selectedId) return;
    void post(`/api/students/${studentId}/assign-track`, { trackId: selectedId, ...(note.trim() ? { note: note.trim() } : {}) }, t("trackAssigned"));
    setOpen(false);
  };

  const row: React.CSSProperties = { display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center" };
  if (!open) {
    return (
      <div style={row}>
        <p style={{ color: ui.color.muted, margin: 0, fontSize: ui.text.xs }}>{t("trackNotSet")}</p>
        <Button size="sm" variant="primary" onClick={() => setOpen(true)}>{t("assignTrackTitle")}</Button>
      </div>
    );
  }

  const isBelowSuggested = suggestedId && tracks.find((x) => x.id === suggestedId)
    ? (tracks.find((x) => x.id === selectedId)?.ordinal ?? 0) < (tracks.find((x) => x.id === suggestedId)!.ordinal)
    : false;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
      <p style={{ color: ui.color.muted, margin: 0, fontSize: ui.text.xs }}>{t("trackNotSet")}</p>
      {tracks.length > 0 && (
        <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}
          style={{ fontFamily: ui.font, padding: `${sp(1)} ${sp(2)}`, borderRadius: ui.radius.sm, border: `1px solid ${ui.color.border}`, background: ui.color.surface, color: ui.color.text }}>
          {tracks.map((x) => (
            <option key={x.id} value={x.id}>{td(x.nameAr)}{x.id === suggestedId ? ` (${t("suggestedTrack")})` : ""}</option>
          ))}
        </select>
      )}
      {isBelowSuggested && <Input placeholder={t("trackNoteRequired")} value={note} onChange={(e) => setNote(e.target.value)} />}
      {!isBelowSuggested && <Input placeholder={t("trackNoteOptional")} value={note} onChange={(e) => setNote(e.target.value)} />}
      <div style={{ display: "flex", gap: sp(2) }}>
        <Button size="sm" variant="primary" onClick={save} disabled={!selectedId || (isBelowSuggested && !note.trim())}>{t("saveTrack")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t("cancel")}</Button>
      </div>
    </div>
  );
}
