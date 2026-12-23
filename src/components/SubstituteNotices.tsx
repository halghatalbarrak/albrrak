"use client";

import { useEffect, useState } from "react";
import type { SubstituteRow } from "@/server/circle-substitute";
import c from "@/components/ui/manage.module.css";
import { apiFetch } from "@/lib/api-fetch";
import { bothCalendars, fill } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";

/** إشعار المعلّم البديل بتوكيلٍ جديدٍ أو بإلغائه، إلى أن يضغط «علمت». لا يعطّل الصفحة إن تعذّر. */
export function SubstituteNotices() {
  const t = useT("substitutes");
  const locale = useLocale();
  const [rows, setRows] = useState<SubstituteRow[]>([]);
  useEffect(() => {
    void apiFetch("/api/circle-substitutes?notices=1")
      .then(async (r) => { if (r.ok) setRows(((await r.json()) as { notices?: SubstituteRow[] }).notices ?? []); })
      .catch(() => {});
  }, []);
  const seen = (id: string) => {
    setRows((p) => p.filter((r) => r.id !== id));
    void apiFetch("/api/circle-substitutes", { method: "PATCH", body: { id } }).catch(() => {});
  };
  return rows.map((r) => (
    <div key={r.id} className={c.note} role="status" data-testid="substitute-notice" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
      <span style={{ flex: "1 1 220px" }}>
        {fill(t(r.state === "cancelled" ? "noticeCancelled" : "noticeNew"), { circle: r.circleName, teacher: r.teacherName, from: bothCalendars(r.startsOn, locale), to: bothCalendars(r.endsOn, locale) })}
      </span>
      <button type="button" className={c.btn} onClick={() => seen(r.id)}>{t("seen")}</button>
    </div>
  ));
}
