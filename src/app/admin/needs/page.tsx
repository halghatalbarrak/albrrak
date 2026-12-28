"use client";

import { useState, type FormEvent } from "react";

import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { Phone } from "@/components/ui/Phone";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { fullDate, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import type { AdminNeed, ContactRow } from "@/server/needs";

const EMPTY = { title: "", count: "", description: "" };
const TAP = { minHeight: 44 };

/** احتياجات الحلقات ورسائل «تواصل مع الإدارة». */
export default function AdminNeedsPage() {
  const { me } = useMe();
  const t = useT("needs"), locale = useLocale(), td = useDataText();
  const { data, state, retry } = useLoad<{ needs: AdminNeed[]; messages: ContactRow[] }>("/api/admin/needs");
  const [form, setForm] = useState<{ id?: string } & typeof EMPTY>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (method: "POST" | "PATCH", body: object): Promise<boolean> => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/admin/needs", { method, body }).catch(() => null);
    setBusy(false);
    if (res?.ok) { retry(); return true; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
    return false;
  };
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await send("POST", { ...form, count: Number(form.count) })) setForm(EMPTY); };
  const when = (iso: string) => fullDate(makkahDayDate(new Date(iso)), locale).hijri;
  const role = (m: ContactRow) => t(m.roles.includes("DONOR") ? "donor" : m.roles.includes("GUARDIAN") ? "guardian" : "staff");

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/needs" title={t("title")} noHero>
      {!data ? (state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={320} />) : (
        <div className={c.form} style={{ maxWidth: 720 }}>
          {error && <p role="alert" className={c.error} style={{ margin: 0 }}>{error}</p>}
          <section className={c.card} data-testid="messages">
            <div className={c.cardTop}><h2>{t("messages")}</h2><span className={c.badge}>{num(data.messages.filter((m) => !m.handledAt).length, locale)}</span></div>
            {data.messages.length === 0 ? <span className={c.sub}>{t("noMessages")}</span> : data.messages.map((m) => (
              <div key={m.id} className={m.handledAt ? c.off : undefined} style={{ borderTop: "1px solid var(--color-border)", paddingTop: 10 }}>
                <b>{td(m.name)}</b> <span className={c.badge}>{role(m)}</span>
                <p style={{ margin: "4px 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.body}</p>
                <div className={c.acts} style={{ alignItems: "center" }}>
                  <span className={c.sub}>{when(m.createdAt)}</span>
                  {m.phone && <Phone value={m.phone} />}
                  <button type="button" className={c.btn} style={TAP} disabled={busy} onClick={() => void send("PATCH", { messageId: m.id, handled: !m.handledAt })}>{t(m.handledAt ? "undo" : "done")}</button>
                </div>
              </div>
            ))}
          </section>

          <form className={c.card} onSubmit={(e) => void submit(e)} data-testid="need-form">
            <h2 style={{ margin: 0, fontSize: 16 }}>{t(form.id ? "edit" : "add")}</h2>
            <p className={c.sub} style={{ margin: 0 }}>{t("hint")}</p>
            <div className={c.two}>
              <label className={c.field}>{t("item")}<input required maxLength={60} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
              <label className={c.field}>{t("count")}<input required type="number" inputMode="numeric" min={1} max={100000} value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></label>
            </div>
            <label className={c.field}>{t("description")}<input maxLength={200} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            <div className={c.acts}>
              <button type="submit" className={c.btnPrimary} style={TAP} disabled={busy}>{t("save")}</button>
              {form.id && <button type="button" className={c.btn} style={TAP} onClick={() => setForm(EMPTY)}>{t("cancel")}</button>}
            </div>
          </form>

          {data.needs.length === 0 && <p className={c.empty}>{t("empty")}</p>}
          {data.needs.map((n) => (
            <section key={n.id} className={`${c.card} ${n.closedAt ? c.off : ""}`} data-testid="need">
              <div className={c.cardTop}><h3>{td(n.title)}</h3><span className={c.badge}>{n.closedAt ? t("closed") : num(n.count, locale)}</span></div>
              {n.description && <span className={c.sub}>{td(n.description)}</span>}
              <div className={c.acts}>
                {!n.closedAt && <button type="button" className={c.btn} style={TAP} disabled={busy} onClick={() => setForm({ id: n.id, title: n.title, count: String(n.count), description: n.description ?? "" })}>{t("editShort")}</button>}
                <button type="button" className={c.btn} style={TAP} disabled={busy} onClick={() => void send("PATCH", { id: n.id, closed: !n.closedAt })}>{t(n.closedAt ? "reopen" : "close")}</button>
              </div>
            </section>
          ))}
        </div>
      )}
    </AppShell>
  );
}
