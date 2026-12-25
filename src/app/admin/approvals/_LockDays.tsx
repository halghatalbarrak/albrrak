"use client";

import { useEffect, useState } from "react";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { bothCalendars, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";

interface Day { circleId: string; circleName: string; date: string; state: "OPEN" | "AUTO_LOCKED" | "TEMP_OPEN" }
const STATE = { OPEN: "stateOpen", AUTO_LOCKED: "stateAutoLocked", TEMP_OPEN: "stateTempOpen" } as const;
const TONE = { OPEN: m.ok, AUTO_LOCKED: m.no, TEMP_OPEN: m.warn };

/** قفل الحضور (docs/ATTENDANCE_LOCK_RULES.md §٩): أيّامٌ لم يعتمدها المعلّم، ومهلة القفل. وطلبات الفتح في الجدول فوقه. */
export function LockDays() {
  const t = useT("attendanceLock");
  const locale = useLocale();
  const days = useLoad<{ days: Day[] }>("/api/attendance/unapproved-days");
  const saved = useLoad<{ graceDays: number }>("/api/attendance/lock-grace");
  const [grace, setGrace] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { if (saved.data) setGrace(String(saved.data.graceDays)); }, [saved.data]);

  const rows = days.data?.days ?? [];
  const valid = /^\d+$/.test(grace);
  const save = async () => {
    setBusy(true); setMsg(null);
    const res = await apiFetch("/api/attendance/lock-grace", { method: "POST", body: { graceDays: Number(grace) } }).catch(() => null);
    const j = res?.ok ? null : ((await res?.json().catch(() => null)) as { error?: string } | null | undefined);
    setBusy(false);
    setMsg(res?.ok ? { text: t("graceSaved"), bad: false } : { text: j?.error ?? t("loadErr"), bad: true });
    if (res?.ok) days.retry();
  };

  return (
    <details className={m.card} data-testid="lock-days" style={{ marginTop: 24 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, minHeight: 44, alignContent: "center" }}>{t("adminTitle")}{rows.length > 0 && ` (${num(rows.length, locale)})`}</summary>
      <div className={m.form}>
        <label className={m.field}>{t("graceTitle")}
          <input type="number" min={0} inputMode="numeric" value={grace} onChange={(e) => setGrace(e.target.value)} style={{ maxWidth: 120 }} />
          <span className={m.sub}>{t("graceHint")}</span>
        </label>
        <div className={m.acts}><button type="button" className={m.btnPrimary} disabled={busy || !valid || !saved.data} onClick={() => void save()}>{t("graceSave")}</button></div>
        {msg && <p className={msg.bad ? m.error : m.note} role="status">{msg.text}</p>}
        <h2 style={{ margin: 0, fontSize: 16 }}>{t("unapprovedTitle")}</h2>
        {days.state === "failed" && <p className={m.error}>{t("loadErr")} <button type="button" className={m.btn} onClick={days.retry}>{t("retry")}</button></p>}
        {days.data && rows.length === 0 && <p className={m.empty}>{t("noUnapproved")}</p>}
        {rows.map((d) => (
          <div key={`${d.circleId}:${d.date}`} className={m.line} data-testid="unapproved-day">
            <span className={m.grow}><b>{d.circleName}</b> · {bothCalendars(d.date, locale)}</span>
            <span className={`${m.badge} ${TONE[d.state]}`}>{t(STATE[d.state])}</span>
          </div>
        ))}
      </div>
    </details>
  );
}
