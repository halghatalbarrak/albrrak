"use client";

import { useEffect, useState } from "react";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { POINT_GROUPS, pointBounds, type PointGroup, type PointsKey, type PointsValues as Values } from "@/lib/points";
import { useLoad } from "@/lib/useLoad";
import s from "./points.module.css";

/** قيم نقاط مُدَّكِر والحصاد: للإدارة الكلّ، ولمدير مُدَّكِر نقاط برنامجه (الخادم يحدّدها). */
export function PointsValues() {
  const t = useT("points");
  const { data, retry } = useLoad<{ groups: PointGroup[]; values: Values }>("/api/points/values");
  const [draft, setDraft] = useState<Partial<Record<PointsKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<"saved" | "failed" | null>(null);
  useEffect(() => { setDraft({}); }, [data]);
  if (!data) return null;
  const changed = (Object.entries(draft) as [PointsKey, string][]).filter(([k, x]) => x !== String(data.values[k]));
  const save = async () => {
    setBusy(true); setSaid(null);
    const res = await apiFetch("/api/points/values", { method: "PUT", body: Object.fromEntries(changed.map(([k, x]) => [k, x === "" ? null : Number(x)])) }).catch(() => null);
    setBusy(false); setSaid(res?.ok ? "saved" : "failed");
    if (res?.ok) retry();
  };
  return (
    <section className={s.box} style={{ marginBottom: 16 }} data-testid="points-values">
      <h2>{t("valuesTitle")}</h2>
      <p>{t("valuesNote")}</p>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {data.groups.map((g) => (
          <div key={g}>
            <h3 className={s.group}>{t(`g_${g}`)}</h3>
            <div className={s.values}>
              {POINT_GROUPS[g].map((k) => {
                const [min, max] = pointBounds(k);
                return <label key={k} className={c.field}>{t(`v_${k}`)}<input type="number" inputMode="numeric" dir="ltr" required min={min} max={max} style={{ minHeight: 44 }} value={draft[k] ?? data.values[k]} onChange={(e) => { setSaid(null); setDraft({ ...draft, [k]: e.target.value }); }} /></label>;
              })}
            </div>
          </div>
        ))}
        {said && <p role={said === "failed" ? "alert" : "status"} className={said === "failed" ? c.error : c.note}>{t(said)}</p>}
        <button type="submit" className={c.btnPrimary} style={{ minHeight: 44, marginTop: 12 }} disabled={busy || !changed.length}>{t("save")}</button>
      </form>
    </section>
  );
}
