"use client";

import { useFormat } from "@/i18n/useFormat";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SubstitutePage, SubstituteRow } from "@/server/circle-substitute";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";

const EMPTY = { circleId: "", substituteId: "", startsOn: "", endsOn: "" };
const TONE = { active: c.ok, upcoming: c.warn, ended: "", cancelled: c.no };

/** توكيل معلّم بديل: المعلّم على حلقاته، والإدارة على أيّ حلقة. الصلاحية في الخادم. */
export default function SubstitutesPage() {
  const { comma } = useFormat();
  const { me } = useMe();
  const t = useT("substitutes");
  const locale = useLocale();
  const [data, setData] = useState<SubstitutePage | null>(null);
  const [failed, setFailed] = useState<"noPermission" | "loadFailed" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = makkahDayDate(new Date());

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/circle-substitutes").catch(() => null);
    if (!res?.ok) { setFailed(res?.status === 401 || res?.status === 403 ? "noPermission" : "loadFailed"); return; }
    const next = (await res.json()) as SubstitutePage;
    setData(next);
    if (next.circles.length === 1) setForm((f) => ({ ...f, circleId: next.circles[0].id }));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = async (method: "POST" | "DELETE", body: object) => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/circle-substitutes", { method, body }).catch(() => null);
    setBusy(false);
    if (res?.ok) { if (method === "POST") setForm(EMPTY); setConfirming(null); await load(); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void send("POST", form); };
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const own = data?.circles.find((x) => x.id === form.circleId)?.teacherIds ?? [];
  const row = (r: SubstituteRow, given: boolean) => (
    <section key={r.id} className={c.card} data-testid="substitute-row">
      <div className={c.cardTop}><b>{r.circleName}</b><span className={`${c.badge} ${TONE[r.state]}`}>{t(r.state)}</span></div>
      <div className={c.sub}>{t("for")} {r.teacherName} · {t("substitute")}: <b>{r.substituteName}</b></div>
      <div className={c.sub}>{t("from")} {bothCalendars(r.startsOn, locale)} · {t("to")} {bothCalendars(r.endsOn, locale)}</div>
      {r.createdByName !== r.teacherName && <div className={c.sub}>{t("createdBy")}: {r.createdByName}</div>}
      {given && (r.state === "active" || r.state === "upcoming") && (
        <div className={c.acts}>
          {confirming === r.id
            ? <button type="button" className={c.btnDanger} disabled={busy} onClick={() => void send("DELETE", { id: r.id })}>{t("confirmCancel")}</button>
            : <button type="button" className={c.btn} disabled={busy} onClick={() => setConfirming(r.id)}>{t("cancel")}</button>}
        </div>
      )}
    </section>
  );

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/substitutes" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbOperate") }, { label: t("title") }]}>
      {failed && <p className={c.error}>{t(failed)} {failed === "loadFailed" && <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button>}</p>}
      {!data && !failed && <Skeleton height={240} />}
      {data && (
        <div className={c.form}>
          <p className={c.note}>{t("intro")}</p>
          {data.circles.length === 0 ? <p className={c.empty}>{t("noCircles")}</p> : (
            <form className={`${c.card} ${c.form}`} onSubmit={submit} data-testid="substitute-form">
              <label className={c.field}>{t("circle")}
                <select required value={form.circleId} onChange={(e) => setForm({ ...form, circleId: e.target.value, substituteId: "" })}>
                  <option value="">{t("pick")}</option>
                  {data.circles.map((x) => <option key={x.id} value={x.id}>{x.nameAr}</option>)}
                </select>
              </label>
              <label className={c.field}>{t("substitute")}
                <select required value={form.substituteId} onChange={set("substituteId")}>
                  <option value="">{t("pick")}</option>
                  {data.teachers.filter((x) => !own.includes(x.id) && x.id !== me?.userId).map((x) => <option key={x.id} value={x.id}>{x.name} — {x.circles.join(locale === "ar" ? comma : ", ")}</option>)}
                </select>
              </label>
              <div className={c.two}>
                <label className={c.field}>{t("from")}<input type="date" required min={today} value={form.startsOn} onChange={set("startsOn")} /></label>
                <label className={c.field}>{t("to")}<input type="date" required min={form.startsOn || today} value={form.endsOn} onChange={set("endsOn")} /></label>
              </div>
              {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
              <div className={c.acts}><button type="submit" className={c.btnPrimary} disabled={busy}>{t("submit")}</button></div>
            </form>
          )}
          {data.received.length > 0 && <><h2 style={{ margin: 0, fontSize: 16 }}>{t("received")}</h2>{data.received.map((r) => row(r, false))}</>}
          <h2 style={{ margin: 0, fontSize: 16 }}>{t("given")}</h2>
          {data.given.length === 0 ? <p className={c.empty}>{t("empty")}</p> : data.given.map((r) => row(r, true))}
        </div>
      )}
    </AppShell>
  );
}
