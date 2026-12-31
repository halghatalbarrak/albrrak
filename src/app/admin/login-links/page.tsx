"use client";

import { useCallback, useEffect, useState } from "react";

import type { LoginLinkRow, LoginLinksTab, LoginStatus } from "@/server/login-links";
import { CallGuardian } from "@/components/CallGuardian";
import { AppShell, Skeleton, DateInput } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fill, hijriDayMonth, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import s from "./login-links.module.css";

interface Data { tabs: LoginLinksTab[]; tab: LoginLinksTab; rows: LoginLinkRow[] }
interface Message { message: string; whatsapp: string }
type Filter = "all" | LoginStatus | "blocked";
const FILTERS: Filter[] = ["all", "NOT_SENT", "SENT", "ENTERED", "blocked"];
const TONE: Record<LoginStatus, string> = { NOT_SENT: c.warn, SENT: "", ENTERED: c.ok };
const matches = (r: LoginLinkRow, f: Filter): boolean => f === "all" || (f === "blocked" ? r.block !== null : r.status === f);
const errorOf = async (res: Response | null): Promise<string | null> =>
  ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? null;

/** إرسال بيانات الدخول: لكلّ اسمٍ رسالةٌ جاهزة برابطٍ يختار به كلمة سرّه. */
export default function LoginLinksPage() {
  const { me } = useMe();
  const t = useT("loginLinks");
  const locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async (tab?: LoginLinksTab) => {
    setFailed(null);
    const res = await apiFetch(`/api/admin/login-links${tab ? `?tab=${tab}` : ""}`).catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    setData((await res.json()) as Data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const q = query.trim();
  const digits = q.replace(/\D/g, "").replace(/^0+/, "");
  const rows = data?.rows.filter((r) => matches(r, filter) && (!q || r.name.includes(q) || (!!digits && !!r.phone?.includes(digits)))) ?? [];

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name} activeHref="/admin/login-links" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title") }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load(data?.tab)}>{t("retry")}</button></p>}
      {!data && !failed && <Skeleton height={320} />}
      {data && !failed && (
        <div className={c.form}>
          <p className={c.note}>{t("intro")}</p>
          {data.tabs.length > 1 && (
            <div className={s.tabs} role="tablist">
              {data.tabs.map((tab) => (
                <button key={tab} type="button" role="tab" aria-selected={tab === data.tab} onClick={() => { setFilter("all"); void load(tab); }}>{t(tab)}</button>
              ))}
            </div>
          )}
          <div className={c.head} style={{ marginBottom: 0 }}>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
          </div>
          <div className={c.chips} style={{ marginBottom: 0 }}>
            {FILTERS.map((f) => (
              <button key={f} type="button" className={c.chip} aria-pressed={f === filter} onClick={() => setFilter(f)}>
                {t(f)} <b>{num(data.rows.filter((r) => matches(r, f)).length, locale)}</b>
              </button>
            ))}
          </div>
          {rows.length === 0 ? <p className={c.empty}>{t("none")}</p> : (
            <ul className={s.list}>{rows.map((r) => <Row key={`${data.tab}-${r.userId}`} row={r} tab={data.tab} onChanged={() => void load(data.tab)} />)}</ul>
          )}
        </div>
      )}
    </AppShell>
  );
}

function Row({ row, tab, onChanged }: { row: LoginLinkRow; tab: LoginLinksTab; onChanged: () => void }) {
  const t = useT("loginLinks");
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [phone, setPhone] = useState(row.phone ?? "");
  const [birthDate, setBirthDate] = useState("");

  const call = async (method: "POST" | "PATCH", body: object): Promise<Response> => {
    setBusy(true); setError(null); setNote(null); setManual(null);
    const res = await apiFetch("/api/admin/login-links", { method, body: { tab, userId: row.userId, ...body } }).catch(() => null);
    setBusy(false);
    if (res?.ok) return res;
    setError((await errorOf(res)) ?? t("failed"));
    throw new Error("failed");
  };
  const message = async (fresh = false): Promise<Message> => (await (await call("POST", { fresh })).json()) as Message;

  // تُفتح النافذة مع الضغطة نفسها: سفاري يحجب ما يُفتح بعد انتظار الخادم.
  const whatsapp = async () => {
    const win = window.open("", "_blank");
    try {
      const m = await message();
      if (win) { win.opener = null; win.location.href = m.whatsapp; } else window.location.href = m.whatsapp;
      onChanged();
    } catch { win?.close(); }
  };

  const copy = async (fresh = false) => {
    if (fresh && !window.confirm(t("freshConfirm"))) return;
    let text = "";
    const pending = message(fresh).then((m) => (text = m.message));
    try {
      // النسخ مع الضغطة نفسها كذلك، ومحتواه يصل بعدها.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write)
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": pending.then((x) => new Blob([x], { type: "text/plain" })) })]);
      else await navigator.clipboard.writeText(await pending);
      setNote(t(fresh ? "freshDone" : "copied"));
    } catch {
      await pending.catch(() => undefined);
      if (!text) return; // رفض الخادم، والسبب ظاهر
      setManual(text);
    }
    onChanged();
  };

  const fix = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await call("PATCH", { ...(phone.trim() && phone.trim() !== row.phone ? { phone } : {}), ...(birthDate ? { birthDate } : {}) });
      setFixing(false); setNote(t("saved")); onChanged();
    } catch { /* السبب ظاهر */ }
  };

  const badPhone = row.block === "NO_PHONE" || row.block === "BAD_PHONE" || row.block === "PHONE_TAKEN";
  const fixable = badPhone || row.block === "NO_BIRTHDATE";
  return (
    <li className={c.card} data-testid="login-row">
      <div className={s.row}>
        <div className={s.who}>
          <span className={c.name}>{row.name}</span>
          <span className={badPhone ? s.bad : c.sub}>{row.phone ? <bdi dir="ltr">{row.phone}</bdi> : t("noPhone")}</span>
          <span className={c.badges}>
            <span className={`${c.badge} ${TONE[row.status]}`}>{t(row.status)}</span>
            {row.sentAt && <span className={c.sub}>{fill(t(row.sentBy ? "sentInfo" : "sentInfoNoName"), { date: hijriDayMonth(row.sentAt.slice(0, 10), locale), name: row.sentBy ?? "" })}</span>}
          </span>
          {row.block && <span className={s.bad}>{t(`why${row.block}`)}</span>}
          {!row.block && row.expired && <span className={s.bad}>{t("expired")}</span>}
          {row.activated && <span className={c.sub}>{t("activated")}</span>}
        </div>
        <div className={c.acts}>
          {!row.block && <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void whatsapp()}>{t("whatsapp")}</button>}
          {!row.block && tab === "GUARDIAN" && <CallGuardian guardians={[row]} />}
          {!row.block && <button type="button" className={c.btn} disabled={busy} onClick={() => void copy()}>{t("copy")}</button>}
          {!row.block && row.sentAt && <button type="button" className={c.link} disabled={busy} onClick={() => void copy(true)}>{t("fresh")}</button>}
          {fixable && !fixing && <button type="button" className={c.btn} onClick={() => setFixing(true)}>{t("fix")}</button>}
        </div>
      </div>
      {fixing && (
        <form className={c.form} onSubmit={(e) => void fix(e)}>
          <label className={c.field}>{t("phone")}<input type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          {row.block === "NO_BIRTHDATE" && <label className={c.field}>{t("birthDate")}<DateInput value={birthDate} onChange={(e) => setBirthDate(e.target.value)} /></label>}
          <div className={c.acts}>
            <button type="submit" className={c.btnPrimary} disabled={busy}>{t("save")}</button>
            <button type="button" className={c.btn} onClick={() => { setFixing(false); setError(null); }}>{t("cancel")}</button>
          </div>
        </form>
      )}
      {note && <p className={s.done} role="status">{note}</p>}
      {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
      {manual && (
        <div className={c.field}>{t("manualCopy")}
          <textarea readOnly rows={8} value={manual} onFocus={(e) => e.target.select()} />
          <button type="button" className={c.btn} onClick={() => setManual(null)}>{t("close")}</button>
        </div>
      )}
    </li>
  );
}
