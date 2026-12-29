"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { UserRow } from "@/server/user-management";
import { AppShell, Modal, RowMenu, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { formatPhoneForDisplay } from "@/lib/phone";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { useNarrow } from "@/lib/use-narrow";
import { computeAge } from "@/server/age-policy";
import { DeleteDialog, DisableDialog, EditDialog, RecordsDialog, RolesDialog } from "./_Dialogs";
import { CopyLink } from "./_RoleFields";
import { conflicts, isStaffRole } from "./_roles";

export type Row = Omit<UserRow, "birthDate"> & { birthDate: string | null };

const TABS = {
  tabAll: () => true,
  tabStaff: (u: Row) => u.muddakirStaff.length > 0 || u.roles.some((r) => isStaffRole(r) || r === "ARIF"),
  tabGuardians: (u: Row) => u.roles.includes("GUARDIAN"),
  tabStudents: (u: Row) => u.roles.includes("STUDENT") || (u.isStudent && !!u.birthDate && computeAge(new Date(u.birthDate), new Date()) >= 13),
  tabNameless: (u: Row) => u.isNameless,
};
type Tab = keyof typeof TABS;
const MAX_BADGES = 3;

/** المستخدمون (§٥): تبويباتٌ بأعدادها، و«أضف الاسم» لمن لا اسم له، ونافذة أدوارٍ واحدة (§٦). */
export default function AdminUsersPage() {
  const { me } = useMe();
  const t = useT("usersList");
  const locale = useLocale();
  const narrow = useNarrow();
  const n = (x: number) => num(x, locale);
  const [users, setUsers] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [tab, setTab] = useState<Tab>("tabAll");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<{ kind: "edit" | "roles" | "delete" | "disable" | "records"; user: Row } | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/admin/users").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    setUsers(((await res.json()) as { users?: Row[] }).users ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const myRoles: string[] = me?.roles ?? [];
  const q = normalizeArabic(search);
  const digits = search.replace(/\D/g, "").replace(/^0/, "");
  const shown = (users ?? []).filter((u) =>
    TABS[tab](u) && (!search.trim() || (q && normalizeArabic(u.name).includes(q)) || (digits && (u.phone ?? "").includes(digits)) || (u.email ?? "").toLowerCase().includes(search.trim().toLowerCase())));

  const send = async (url: string, method: string, body: unknown): Promise<unknown> => {
    setError(null);
    setNote(null);
    const res = await apiFetch(url, { method, body }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    if (res?.ok) return j ?? {};
    setError(j?.error ?? t("failed"));
    return null;
  };
  const enterAs = async (u: Row, how: "start" | "preview") => { if (await send(`/api/impersonate/${how}`, "POST", { targetUserId: u.id })) window.location.href = "/"; };
  const reset = async (u: Row) => {
    const j = (await send("/api/admin/users/reset", "POST", { userId: u.id })) as { activationUrl: string } | null;
    if (j) setLink({ name: u.name || t("noName"), url: j.activationUrl });
  };
  const enable = async (u: Row) => { if (await send(`/api/admin/users/${u.id}`, "PATCH", { isActive: true })) void load(); };

  const menu = (u: Row) => (
    <RowMenu name={u.name || t("noName")} groups={[
      [{ label: t("aEdit"), onSelect: () => setDialog({ kind: "edit", user: u }) }, { label: t("aRoles"), onSelect: () => setDialog({ kind: "roles", user: u }) }, { label: t("aRecords"), onSelect: () => setDialog({ kind: "records", user: u }) }],
      [
        ...((myRoles.includes("SUPER_ADMIN") || myRoles.includes("CIRCLE_MANAGER")) && u.roles.includes("GUARDIAN") ? [{ label: t("aPreview"), onSelect: () => void enterAs(u, "preview") }] : []),
        ...(myRoles.includes("TECH_ADMIN") && !u.roles.includes("TECH_ADMIN") ? [{ label: t("aImpersonate"), onSelect: () => void enterAs(u, "start") }] : []),
        { label: t("aReset"), onSelect: () => void reset(u) },
      ],
      [{ label: t(u.isActive ? "aDisable" : "aEnable"), onSelect: () => (u.isActive ? setDialog({ kind: "disable", user: u }) : void enable(u)) }, { label: t("aDelete"), onSelect: () => setDialog({ kind: "delete", user: u }), danger: true }],
    ]} />
  );
  const name = (u: Row) => (u.isNameless
    ? <button type="button" className={c.link} onClick={() => setDialog({ kind: "edit", user: u })}>{t("addName")}</button>
    : <span className={u.isActive ? c.name : `${c.name} ${c.off}`}>{u.name}</span>);
  const roles = (u: Row) => {
    const all = [...u.roles.map((r) => t(`r${r}`)), ...u.muddakirStaff.map((r) => `${t("muddakir")}: ${t(`m${r}`)}`), ...(u.isMuddakirHafiz ? [`${t("muddakir")}: ${t("mHAFIZ")}`] : [])];
    if (u.isStudent && !u.roles.includes("STUDENT")) all.push(t("rSTUDENT"));
    const rest = all.slice(MAX_BADGES);
    return (
      <span className={c.badges}>
        {all.slice(0, MAX_BADGES).map((x) => <span key={x} className={c.badge}>{x}</span>)}
        {rest.length > 0 && <span className={c.badge} title={rest.join(" · ")}>+{n(rest.length)}</span>}
        {conflicts(u.roles, u.muddakirStaff) && <span role="img" aria-label={t("conflict")} title={t("conflict")}>⚠</span>}
      </span>
    );
  };
  const state = (u: Row) => <span className={`${c.badge} ${u.isActive ? c.ok : c.no}`}>{t(u.isActive ? "stateOn" : "stateOff")}</span>;
  const phone = (u: Row) => <bdi dir="ltr" className={c.sub}>{u.phone ? formatPhoneForDisplay(u.phone) : "—"}</bdi>;
  const done = (text?: string) => { setNote(text ?? null); void load(); };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/users" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title") }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {error && <p className={c.error} role="alert">{error}</p>}
      {note && <p className={c.note} role="status" style={{ marginBottom: 12 }}>{note}</p>}
      {!users && !failed && <Skeleton height={320} />}

      {users && (
        <>
          <div className={c.head}>
            <input type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} />
            <Link className={c.btnPrimary} href="/admin/users/new">{t("add")}</Link>
          </div>
          <div className={c.chips}>
            {(Object.keys(TABS) as Tab[]).map((k) => (
              <button key={k} type="button" className={c.chip} aria-pressed={tab === k} data-testid={k} onClick={() => setTab(k)}>{t(k)}<b>{n(users.filter(TABS[k]).length)}</b></button>
            ))}
          </div>

          {shown.length === 0 ? <div className={`${c.card} ${c.empty}`}>{t("empty")}</div> : narrow ? (
            <div className={c.grid}>
              {shown.map((u) => (
                <article key={u.id} className={c.card} data-testid="user-row">
                  <div className={c.cardTop}>{name(u)}{menu(u)}</div>
                  <div className={c.line}>{phone(u)}{state(u)}</div>
                  {roles(u)}
                </article>
              ))}
            </div>
          ) : (
            <div className={c.wrap}>
              <table className={c.table}>
                <thead><tr>{["colName", "colPhone", "colRoles", "colState"].map((h) => <th key={h}>{t(h)}</th>)}<th /></tr></thead>
                <tbody>
                  {shown.map((u) => <tr key={u.id} data-testid="user-row"><td>{name(u)}</td><td>{phone(u)}</td><td>{roles(u)}</td><td>{state(u)}</td><td>{menu(u)}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {dialog?.kind === "roles" && <RolesDialog user={dialog.user} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "edit" && <EditDialog user={dialog.user} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "delete" && <DeleteDialog user={dialog.user} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "disable" && <DisableDialog user={dialog.user} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "records" && <RecordsDialog user={dialog.user} onClose={() => setDialog(null)} onDone={done} />}
      {link && (
        <Modal open onClose={() => setLink(null)} title={fill(t("linkTitle"), { name: link.name })} footer={<button type="button" className={c.btn} onClick={() => setLink(null)}>{t("close")}</button>}>
          <div className={c.form}><p className={c.note}>{t("linkHint")}</p><CopyLink url={link.url} /></div>
        </Modal>
      )}
    </AppShell>
  );
}
