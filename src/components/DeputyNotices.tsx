"use client";

import { useEffect, useState } from "react";
import type { DeputyNotice } from "@/server/muddakir-deputy";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { bothCalendars, fill } from "@/lib/ui-format";

const API = "/api/muddakir/deputies";
const TEXT = { deputy: ["noticeDeputy", "noticeDeputyEnd"], hafiz: ["noticeHafiz", "noticeHafizEnd"] } as const;

/** إشعار الإنابة للنائب وللحافظ، إلى أن يضغط «علمت». لا يعطّل الصفحة إن تعذّر. */
export function DeputyNotices() {
  const t = useT("deputies"), td = useDataText();
  const locale = useLocale();
  const { comma } = useFormat();
  const [rows, setRows] = useState<DeputyNotice[]>([]);
  useEffect(() => {
    void apiFetch(`${API}?notices=1`)
      .then(async (r) => { if (r.ok) setRows(((await r.json()) as { notices?: DeputyNotice[] }).notices ?? []); })
      .catch(() => {});
  }, []);
  const seen = (id: string) => {
    setRows((p) => p.filter((r) => r.id !== id));
    void apiFetch(API, { method: "PATCH", body: { id } }).catch(() => {});
  };
  return rows.map((r) => (
    <div key={`${r.side}${r.id}`} className={c.note} role="status" data-testid="deputy-notice" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
      <span style={{ flex: "1 1 220px" }}>
        {fill(t(TEXT[r.side][r.cancelled ? 1 : 0]), { absent: td(r.absentName), deputy: td(r.deputyName), from: bothCalendars(r.from, locale), to: bothCalendars(r.to, locale), names: r.hafiz.map(td).join(comma) })}
      </span>
      <button type="button" className={c.btn} onClick={() => seen(r.id)}>{t("seen")}</button>
    </div>
  ));
}
