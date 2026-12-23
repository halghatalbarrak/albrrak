"use client";
import { useEffect, useState } from "react";
import { Button, sp, ui } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { num } from "@/lib/ui-format";
import c from "./unified.module.css";

type NoteCategory = "BEHAVIOR" | "HIFZ" | "ABSENCE" | "EXCELLENCE" | "OTHER";
type NoteStatus = "NEW" | "INTERNAL" | "SENT_TO_GUARDIAN";

interface Note {
  id: string;
  category: NoteCategory;
  body: string;
  status: NoteStatus;
  authorId: string;
  createdAt: string;
}

const CAT_ORDER: NoteCategory[] = ["BEHAVIOR", "HIFZ", "ABSENCE", "EXCELLENCE", "OTHER"];

export function NotesSection({ studentId, currentUserId }: { studentId: string; currentUserId: string }) {
  const t = useT("unified");
  const locale = useLocale();
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState<NoteCategory>("BEHAVIOR");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitDone, setSubmitDone] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [expanded, setExpanded] = useState(false);

  const loadNotes = async () => {
    setLoading(true);
    const r = await apiFetch(`/api/students/${studentId}/notes`);
    if (r.ok) {
      const j = (await r.json()) as { notes: Note[] };
      setNotes(j.notes);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (expanded) void loadNotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, expanded]);

  const handleSubmit = async () => {
    if (!body.trim()) return;
    setSubmitting(true);
    const r = await apiFetch(`/api/students/${studentId}/notes`, { method: "POST", body: { category, body } });
    setSubmitting(false);
    if (r.ok) {
      setBody("");
      setSubmitDone(true);
      void loadNotes();
      setTimeout(() => setSubmitDone(false), 2000);
    }
  };

  const handleEdit = async (noteId: string) => {
    if (!editBody.trim()) return;
    const r = await apiFetch(`/api/notes/${noteId}`, { method: "PATCH", body: { body: editBody } });
    if (r.ok) {
      setEditingId(null);
      void loadNotes();
    }
  };

  const textareaStyle: React.CSSProperties = {
    fontFamily: ui.font,
    fontSize: ui.text.xs,
    padding: `${sp(1)} ${sp(2)}`,
    borderRadius: 6,
    border: `1px solid ${ui.color.border}`,
    resize: "vertical",
    width: "100%",
    boxSizing: "border-box",
  };

  return (
    <div>
      <button type="button" className={`${c.pr} ${expanded ? c.prOn : ""}`} aria-expanded={expanded} data-testid="notes-section-toggle" onClick={() => setExpanded((p) => !p)}>
        ✎ {t("notes")}{notes.length > 0 ? ` ${num(notes.length, locale)}` : ""}
      </button>

      {expanded && (
        <div style={{ display: "flex", flexDirection: "column", gap: sp(3), marginTop: sp(2) }}>
          {/* نموذج الإضافة */}
          <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
            <div style={{ display: "flex", gap: sp(1), flexWrap: "wrap" }}>
              {CAT_ORDER.map((k) => (
                <Button
                  key={k}
                  size="sm"
                  variant={category === k ? "primary" : "ghost"}
                  onClick={() => setCategory(k)}
                  data-testid={`note-cat-${k}`}
                >
                  {t(`note${k}`)}
                </Button>
              ))}
            </div>
            <textarea
              data-testid="note-body-input"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t("noteBodyPlaceholder")}
              rows={2}
              style={textareaStyle}
            />
            <div style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
              <Button
                size="sm"
                variant="primary"
                disabled={submitting || !body.trim()}
                data-testid="note-submit-btn"
                onClick={() => void handleSubmit()}
              >
                {submitting ? t("noteSubmitting") : t("noteSubmitBtn")}
              </Button>
              {submitDone && (
                <span style={{ fontSize: ui.text.xs, color: ui.color.success }}>
                  {t("noteSubmitSuccess")}
                </span>
              )}
            </div>
          </div>

          {/* قائمة الملاحظات */}
          {loading ? (
            <p style={{ fontSize: ui.text.xs, color: ui.color.muted, margin: 0 }}>...</p>
          ) : notes.length === 0 ? (
            <p data-testid="notesEmpty" style={{ fontSize: ui.text.xs, color: ui.color.muted, margin: 0 }}>{t("notesEmpty")}</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
              {notes.map((n) => (
                <div
                  key={n.id}
                  data-testid={`note-item-${n.id}`}
                  style={{ padding: `${sp(2)} ${sp(3)}`, background: ui.color.surface, borderRadius: 8, border: `1px solid ${ui.color.border}`, fontSize: ui.text.xs }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: sp(1) }}>
                    <span style={{ color: ui.color.muted }}>{t(`note${n.category}`)}</span>
                    <span style={{ color: ui.color.muted }}>{t(`note${n.status}`)}</span>
                  </div>
                  {editingId === n.id ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
                      <textarea
                        data-testid={`note-edit-input-${n.id}`}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        rows={2}
                        style={textareaStyle}
                      />
                      <div style={{ display: "flex", gap: sp(1) }}>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => void handleEdit(n.id)}
                          data-testid={`note-edit-save-${n.id}`}
                        >
                          {t("noteEditSaveBtn")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                          {"✕"}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <span>{n.body}</span>
                      {n.status === "NEW" && n.authorId === currentUserId && (
                        <Button
                          size="sm"
                          variant="ghost"
                          data-testid={`note-edit-btn-${n.id}`}
                          onClick={() => { setEditingId(n.id); setEditBody(n.body); }}
                        >
                          {t("noteEditBtn")}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
