"use client";

import { useSide } from "@/lib/useAdminMode";
import { useState } from "react";
import { AppShell, EmptyState, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { apiFetch } from "@/lib/api-fetch";
import { fill, fullDate, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import { useLocale, useT } from "@/i18n/useT";
import type { AbsenceReview, ReviewCircle, ReviewDay, ReviewRow } from "@/server/absence-review";
import s from "./review.module.css";

/** كشف سجلّات «غائب» التي قد تكون خطأً، حسب الحلقة: يصحّحها المعلّم أو يؤكّد الغياب. */
export default function AbsenceReviewPage() {
  const t = useT("attendance"), tu = useT("unified"), te = useT("errors");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { me } = useMe();
  const { base, q: sideQ } = useSide();
  const { data, state, retry } = useLoad<AbsenceReview>(`/api/attendance/review${sideQ}`);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(url: string, body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
    if (!res?.ok) {
      const j = (await res?.json().catch(() => null)) as { key?: string; error?: string } | null;
      setErr((j?.key && te(j.key)) || j?.error || t("reviewFailed"));
    }
    setBusy(false);
    retry();
  }
  const wait = busy || state === "loading";
  const mark = (c: ReviewCircle, d: ReviewDay, r: ReviewRow, status: string) => void send(`/api/circles/${c.circleId}/mark-attendance`, { studentId: r.studentId, status, date: d.date });

  const row = (c: ReviewCircle, d: ReviewDay, r: ReviewRow) => (
    <div key={r.studentId} className={s.row} data-testid="review-row">
      <div className={s.who}>
        <b>{r.name}</b>
        <span className={r.recited.length ? s.yes : undefined}>{r.recited.length ? fill(t("reviewRecited"), { x: r.recited.map((x) => t(`recited_${x}`)).join(" · ") }) : t("reviewNoRecited")}</span>
        <span className={r.deducted ? s.lost : undefined}>
          {r.returned ? fill(t("reviewReturned"), { n: n(r.returned) }) : r.deducted ? fill(t("reviewDeducted"), { n: n(r.deducted) }) : t("reviewNoPoints")}
        </span>
      </div>
      {r.state === "PENDING" ? (
        <div className={s.acts}>
          <button type="button" className={m.btnPrimary} disabled={wait || d.locked} onClick={() => mark(c, d, r, "PRESENT")}>{t("reviewWasPresent")}</button>
          <button type="button" className={m.btn} disabled={wait || d.locked} onClick={() => mark(c, d, r, "LATE")}>{t("reviewWasLate")}</button>
          <button type="button" className={m.btn} disabled={wait} onClick={() => void send("/api/attendance/review", { circleId: c.circleId, studentId: r.studentId, date: d.date })}>{t("reviewWasAbsent")}</button>
        </div>
      ) : (
        <div className={s.acts}>
          <span className={s.done}>{r.state === "CORRECTED" ? fill(t("reviewCorrected"), { x: tu(`att${r.status}`) }) : t("reviewConfirmed")}</span>
          {!d.locked && <button type="button" className={m.link} disabled={wait} onClick={() => mark(c, d, r, r.state === "CORRECTED" ? "ABSENT_UNEXCUSED" : "PRESENT")}>{t(r.state === "CORRECTED" ? "reviewUndo" : "reviewWasPresent")}</button>}
        </div>
      )}
    </div>
  );

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref={`${base}/attendance`} title={t("reviewTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbSelf"), href: `${base}/attendance` }, { label: t("reviewTitle") }]}>
      <p className={m.note} style={{ marginBottom: 12 }}>{t("reviewWhy")}</p>
      {err && <p className={m.error} role="alert">{err}</p>}
      {state === "failed" && <p className={m.error}>{t("listFailed")} <button type="button" className={m.btn} onClick={retry}>{t("reviewRetry")}</button></p>}
      {!data && state === "loading" && <Skeleton height={220} />}
      {data && data.circles.length === 0 && <EmptyState title={t("reviewEmpty")} />}
      {data && data.circles.length > 0 && <p className={s.sub} style={{ marginBottom: 10 }} aria-live="polite">{data.pending ? fill(t("reviewLeft"), { n: n(data.pending) }) : t("reviewAllDone")}</p>}
      {data?.circles.map((c) => (
        <section key={c.circleId} className={s.circle} data-testid="review-circle">
          <h2>{c.name}</h2>
          {c.teacherName && <p className={s.sub}>{c.teacherName}</p>}
          {c.days.map((d) => {
            const { hijri, gregorian } = fullDate(d.date, locale);
            const left = d.rows.some((r) => r.state === "PENDING");
            return (
              <div key={d.date} className={s.day} data-testid="review-day">
                <div className={s.dayHead}>
                  <div><h3>{hijri}</h3><p className={s.sub}>{gregorian}{d.locked && left ? ` · ${t(data.canUnlock ? "reviewLockedAdmin" : d.requested ? "reviewWaiting" : "reviewLocked")}` : ""}</p></div>
                  {d.locked && left && (data.canUnlock
                    ? <button type="button" className={m.btnPrimary} disabled={wait} onClick={() => void send(`/api/circles/${c.circleId}/attendance/unlock`, { date: d.date, reason: t("reviewReason") })}>{t("reviewUnlock")}</button>
                    : !d.requested && <button type="button" className={m.btnPrimary} disabled={wait} onClick={() => void send(`/api/circles/${c.circleId}/attendance/unlock-request`, { date: d.date, reason: t("reviewReason") })}>{t("reviewRequest")}</button>)}
                </div>
                {d.rows.map((r) => row(c, d, r))}
              </div>
            );
          })}
        </section>
      ))}
    </AppShell>
  );
}
