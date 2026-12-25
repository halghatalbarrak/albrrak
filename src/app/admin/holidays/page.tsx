"use client";

import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { HolidayRow } from "@/server/annual-holidays";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fullDate } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { upcomingFirst } from "@/lib/date-order";
import { makkahDayDate } from "@/lib/makkah-day";

const EMPTY = { nameAr: "", startsOn: "", endsOn: "" };

/** الإجازات السنويّة: يُدخلها المدير ويعدّلها، وتُستثنى من تاريخ الختمة المتوقّع. */
export default function HolidaysPage() {
  const td = useDataText();
  const { me } = useMe();
  const t = useT("holidays");
  const locale = useLocale();
  const [rows, setRows] = useState<HolidayRow[] | null>(null);
  const [failed, setFailed] = useState<"noPermission" | "loadFailed" | null>(null);
  const [form, setForm] = useState<{ id?: string } & typeof EMPTY>(EMPTY);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/admin/holidays").catch(() => null);
    if (res?.ok) setRows(((await res.json()) as { holidays: HolidayRow[] }).holidays);
    else setFailed(res?.status === 401 || res?.status === 403 ? "noPermission" : "loadFailed");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = async (method: "POST" | "PATCH" | "DELETE", body: object) => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/admin/holidays", { method, body }).catch(() => null);
    setBusy(false);
    if (res?.ok) { setForm(EMPTY); setConfirming(null); await load(); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void send(form.id ? "PATCH" : "POST", form); };
  const day = (iso: string) => { const d = fullDate(iso, locale); return <span key={iso}>{d.hijri}<br /><span className={c.sub}>{d.gregorian}</span></span>; };
  const field = (key: "nameAr" | "startsOn" | "endsOn", label: string, type: "text" | "date") => (
    <label className={c.field}>{label}
      <input type={type} required maxLength={100} min={key === "endsOn" ? form.startsOn || undefined : undefined} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/holidays" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title") }]}>
      {failed && <p className={c.error}>{t(failed)} {failed === "loadFailed" && <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button>}</p>}
      {!rows && !failed && <Skeleton height={240} />}
      {rows && (
        <div className={c.form}>
          <p className={c.note}>{t("intro")}</p>
          <form className={`${c.card} ${c.form}`} onSubmit={submit} data-testid="holiday-form">
            {field("nameAr", t("name"), "text")}
            <div className={c.two}>{field("startsOn", t("from"), "date")}{field("endsOn", t("to"), "date")}</div>
            {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
            <div className={c.acts}>
              <button type="submit" className={c.btnPrimary} disabled={busy}>{t(form.id ? "save" : "add")}</button>
              {form.id && <button type="button" className={c.btn} onClick={() => { setForm(EMPTY); setError(null); }}>{t("cancel")}</button>}
            </div>
          </form>
          {rows.length === 0 ? <p className={c.empty}>{t("empty")}</p> : upcomingFirst(rows, (r) => r.startsOn, makkahDayDate(new Date()), (r) => r.endsOn).map((r) => (
            <section key={r.id} className={c.card} data-testid="holiday-row">
              <b>{td(r.nameAr)}</b>
              <div className={c.two}><div><div className={c.sub}>{t("from")}</div>{day(r.startsOn)}</div><div><div className={c.sub}>{t("to")}</div>{day(r.endsOn)}</div></div>
              <div className={c.acts}>
                <button type="button" className={c.btn} disabled={busy} onClick={() => { setForm(r); setError(null); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{t("edit")}</button>
                {confirming === r.id
                  ? <button type="button" className={c.btnDanger} disabled={busy} onClick={() => void send("DELETE", { id: r.id })}>{t("confirmRemove")}</button>
                  : <button type="button" className={c.btn} disabled={busy} onClick={() => setConfirming(r.id)}>{t("remove")}</button>}
              </div>
            </section>
          ))}
        </div>
      )}
    </AppShell>
  );
}
