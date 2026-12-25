"use client";

import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useState } from "react";
import type { AllLists, ListItem, ListKind } from "@/server/list-values";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";

/** القوائم (§١٠): بطاقةٌ لكلّ قائمة، والإضافة داخلها. بترتيب حقول «إضافة طالب». */
export default function AdminListsPage() {
  const { me } = useMe();
  const t = useT("lists");
  const locale = useLocale();
  const [lists, setLists] = useState<AllLists | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/admin/lists").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    setLists((await res.json()) as AllLists);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const sections: [ListKind, ListItem[] | undefined][] = lists ? [
    ["idType", lists.profile?.idType], ["nationality", lists.nationalities], ["familyStatus", lists.profile?.familyStatus],
    ["schoolStage", lists.schoolStages], ["entityType", lists.profile?.entityType], ["guardianRelation", lists.guardianRelations],
  ] : [];

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/lists" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title") }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {!lists && !failed && <Skeleton height={320} />}
      {lists && (
        <div className={c.form}>
          <p className={c.note}>{t("intro")} {!lists.profile && t("pending")}</p>
          <div className={c.grid}>
            {sections.map(([kind, items]) => items && <ListCard key={kind} kind={kind} items={items} count={num(items.length, locale)} onChanged={() => void load()} />)}
          </div>
        </div>
      )}
    </AppShell>
  );
}

function ListCard({ kind, items, count, onChanged }: { kind: ListKind; items: ListItem[]; count: string; onChanged: () => void }) {
  const td = useDataText();
  const t = useT("lists");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (method: "POST" | "PATCH", body: object): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/admin/lists", { method, body: { kind, ...body } }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onChanged(); return true; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
    return false;
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (value.trim() && (await send("POST", { nameAr: value.trim() }))) setValue("");
  };

  return (
    <section className={c.card} data-testid={`list-${kind}`}>
      <div className={c.cardTop}><h2>{t(kind)}</h2><span className={c.badge}>{count}</span></div>
      <form className={c.copy} onSubmit={(e) => void add(e)}>
        <input value={value} placeholder={t("newValue")} aria-label={`${t("newValue")} ${t(kind)}`} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className={c.btn} disabled={busy || !value.trim()}>{t("add")}</button>
      </form>
      {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
      {items.length === 0 ? <span className={c.sub}>{t("empty")}</span> : (
        <ul className={c.values}>
          {items.map((i) => (
            <li key={i.id}>
              <span className={i.isActive ? undefined : c.off}>{td(i.nameAr)} {!i.isActive && <span className={c.badge}>{t("off")}</span>}</span>
              <button type="button" className={c.link} disabled={busy} onClick={() => void send("PATCH", { id: i.id, isActive: !i.isActive })}>{t(i.isActive ? "disable" : "enable")}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
