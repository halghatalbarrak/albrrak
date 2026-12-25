"use client";

import { useState, type ReactNode } from "react";
import { Modal } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { bothCalendars, fill } from "@/lib/ui-format";
import type { LastFollowUp } from "@/server/follow-ups";
import s from "./follow-done.module.css";

const URL = "/api/admin/follow-ups";
interface Row { studentId: string; name: string }

/** «تمت المتابعة»: زرٌّ لكلّ صفّ، وسطر التراجع بعدها. تُحمَّل القائمة من جديد بعد كلّ تغيير. */
export function useFollowDone(onChanged: () => void): { button: (row: Row) => ReactNode; undo: ReactNode } {
  const t = useT("followUp");
  const [row, setRow] = useState<Row | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [last, setLast] = useState<{ id: string; name: string } | null>(null);

  const send = async (init: Parameters<typeof apiFetch>[1], url = URL): Promise<{ id?: string } | null> => {
    setBusy(true); setError(false);
    const res = await apiFetch(url, init).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setError(true); return null; }
    onChanged();
    return (await res.json().catch(() => null)) as { id?: string } | null;
  };
  const save = async () => {
    const saved = await send({ method: "POST", body: { studentId: row!.studentId, note } });
    if (saved?.id) { setLast({ id: saved.id, name: row!.name }); setRow(null); }
  };
  const revert = async () => { if (await send({ method: "DELETE" }, `${URL}?id=${encodeURIComponent(last!.id)}`)) setLast(null); };

  return {
    button: (r) => <button type="button" className={`${m.btn} ${s.tap}`} aria-label={`${t("done")} — ${r.name}`} onClick={() => { setRow({ studentId: r.studentId, name: r.name }); setNote(""); setError(false); }}>{t("done")}</button>,
    undo: (
      <>
        {last && (
          <p role="status" className={s.saved}>
            <span>✓ {fill(t("saved"), { name: last.name })}{error && !row && <b> {t("failed")}</b>}</span>
            <button type="button" className={`${m.btn} ${s.tap}`} disabled={busy} onClick={() => void revert()}>{t("undo")}</button>
          </p>
        )}
        <Modal open={!!row} onClose={() => setRow(null)} title={fill(t("dialog"), { name: row?.name ?? "" })} footer={(
          <>
            <button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={busy} onClick={() => void save()}>{t("save")}</button>
            <button type="button" className={`${m.btn} ${s.tap}`} onClick={() => setRow(null)}>{t("cancel")}</button>
          </>
        )}>
          <label className={m.field}>{t("note")}<textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <p className={s.hint}>{t("hint")}</p>
          {error && <p role="alert" className={m.error}>{t("failed")}</p>}
        </Modal>
      </>
    ),
  };
}

/** لمن عاد إلى القائمة بعد متابعته. */
export function FollowedBefore({ last }: { last: LastFollowUp | null | undefined }) {
  const t = useT("followUp"), locale = useLocale();
  if (!last) return null;
  return (
    <span className={s.before} data-testid="followed-before">
      {fill(t(last.same ? "before" : "beforeOther"), { date: bothCalendars(last.on, locale) })} · {fill(t("by"), { name: last.by })}
      {last.note && <span className={s.note}>{last.note}</span>}
    </span>
  );
}
