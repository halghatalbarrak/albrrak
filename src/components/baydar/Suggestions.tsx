"use client";

import { useCallback, useEffect, useState } from "react";

import { Modal } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useFormat } from "@/i18n/useFormat";
import { useT } from "@/i18n/useT";
import type { MySuggestion } from "@/server/gift-suggestions";
import s from "./baydar.module.css";
import { call } from "./client";

const MAX_PENDING = 3;
export const STATUS = {
  PENDING: { key: "stPending", tone: m.warn }, APPROVED: { key: "stApproved", tone: m.ok }, REJECTED: { key: "stRejected", tone: m.no },
} as const;

/** «اقتراح هدية». بلا `studentId`: الطالب نفسه، يقترح ويرى الردّ. وبه: ابنٌ لوليّ أمره، للعرض. */
export function Suggestions({ studentId }: { studentId?: string }) {
  const t = useT("market"), { hijri } = useFormat();
  const [rows, setRows] = useState<MySuggestion[] | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""), [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ suggestions: MySuggestion[] }>(`/api/market/suggestions${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ""}`);
    if (!r.data) return;
    setRows(r.data.suggestions);
    // يبقى التنبيه ظاهراً في هذه الفتحة، ولا يعود بعدها.
    if (!studentId && r.data.suggestions.some((x) => x.fresh)) void call("/api/market/suggestions", { method: "PATCH" });
  }, [studentId]);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    setBusy(true); setError(null);
    const r = await call("/api/market/suggestions", { method: "POST", body: { nameAr: name, reason } });
    setBusy(false);
    if (!r.data) { setError(r.error ?? t("errDoAction")); return; }
    setOpen(false); setName(""); setReason("");
    await load();
  };

  if (!rows || (studentId && !rows.length)) return null;
  const full = rows.filter((x) => x.status === "PENDING").length >= MAX_PENDING;
  return (
    <section className={s.box} data-testid="suggestions">
      <div className={s.between}>
        <h2>{t(studentId ? "sugChild" : "sugMine")}</h2>
        {!studentId && <button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={full} onClick={() => { setOpen(true); setError(null); }}>{t("sugAdd")}</button>}
      </div>
      {!studentId && full && <p className={s.sub}>{t("sugFull")}</p>}
      {rows.length === 0 && <p className={s.sub}>{t("sugEmpty")}</p>}
      {rows.length > 0 && (
        <ul className={s.list}>
          {rows.map((x) => (
            <li key={x.id} className={x.fresh ? s.alert : ""} data-testid="suggestion">
              <div className={s.between}>
                <b>{x.nameAr}</b>
                <span className={m.badges}>{x.fresh && !studentId && <span className={m.badge}>{t("sugNew")}</span>}<span className={`${m.badge} ${STATUS[x.status].tone}`}>{t(STATUS[x.status].key)}</span></span>
              </div>
              {x.reason && <p className={s.sub}>{x.reason}</p>}
              {x.decisionReason && <p className={s.reason}>{t("answer")}: {x.decisionReason}</p>}
              <span className={s.sub}>{hijri(x.createdAt.slice(0, 10))}</span>
            </li>
          ))}
        </ul>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t("sugAdd")} footer={<button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={busy || !name.trim()} onClick={() => void add()}>{t("sugSend")}</button>}>
        <div className={m.form}>
          <label className={m.field}>{t("sugName")}<input value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} /></label>
          <label className={m.field}>{t("sugWhy")}<textarea value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
          {error && <p role="alert" className={m.error}>{error}</p>}
        </div>
      </Modal>
    </section>
  );
}
