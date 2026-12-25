"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Badge, Button, Field, Input, Table, ui, sp, type Column } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { LIST } from "../shared";

interface Cat { id: string; nameAr: string; sortOrder: number; active: boolean }

const EMPTY = { id: "", nameAr: "", sortOrder: "0" };

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function AdminMarketCategoriesPage() {
  const t = useT("market");
  const { me } = useMe();
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const t_ = await tok();
    if (!t_) return;
    const res = await fetch("/api/admin/market/categories", { headers: { authorization: `Bearer ${t_}` } });
    if (!res.ok) { setErr(t("catErrFetch")); return; }
    const data = (await res.json()) as { categories: Cat[] };
    setCats(data.categories);
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  async function save() {
    const t_ = await tok();
    if (!t_) return;
    setSaving(true); setErr(null);
    const body = { ...(form.id ? { id: form.id } : {}), nameAr: form.nameAr.trim(), sortOrder: Number(form.sortOrder) || 0 };
    const res = await fetch("/api/admin/market/categories", {
      method: form.id ? "PATCH" : "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t_}` },
      body: JSON.stringify(body),
    });
    if (res.ok) { setForm(EMPTY); void load(); }
    else { const j = (await res.json().catch(() => ({}))) as { error?: string }; setErr(j.error ?? t("catErrSave")); }
    setSaving(false);
  }

  async function toggle(cat: Cat) {
    const t_ = await tok();
    if (!t_) return;
    const res = await fetch("/api/admin/market/categories", {
      method: "PATCH", headers: { "content-type": "application/json", authorization: `Bearer ${t_}` },
      body: JSON.stringify({ id: cat.id, active: !cat.active }),
    });
    if (res.ok) void load();
    else setErr(t("catErrToggle"));
  }

  const cols: Column<Cat>[] = [
    { key: "name", header: t("catColName"), cell: (c) => c.nameAr },
    { key: "sort", header: t("catColSort"), cell: (c) => String(c.sortOrder) },
    { key: "state", header: t("catColState"), cell: (c) => c.active ? <Badge tone="success">{t("catActive")}</Badge> : <Badge tone="neutral">{t("catInactive")}</Badge> },
    { key: "act", header: t("catColAction"), cell: (c) => (
      <div style={{ display: "flex", gap: sp(2) }}>
        <Button variant="ghost" size="sm" onClick={() => setForm({ id: c.id, nameAr: c.nameAr, sortOrder: String(c.sortOrder) })}>{t("catActEdit")}</Button>
        <Button variant="ghost" size="sm" onClick={() => void toggle(c)}>{c.active ? t("catActDeactivate") : t("catActActivate")}</Button>
      </div>
    ) },
  ];

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/market"
      title={t("catsPageTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("crumbBaydar"), href: LIST }, { label: t("catsPageTitle") }]}>

      {/* نموذج الإضافة/التعديل */}
      <section style={{ background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, padding: sp(4), maxWidth: 480, marginBottom: sp(5) }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: sp(2) }}>
          <Field label={t("catFormName")}>
            <Input value={form.nameAr} onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))} placeholder={t("catFormNamePlaceholder")} />
          </Field>
          <Field label={t("catFormSort")}>
            <Input type="number" value={form.sortOrder} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} style={{ width: 72 }} />
          </Field>
        </div>
        {err && <p style={{ color: ui.color.danger, margin: `${sp(1)} 0 0` }}>{err}</p>}
        <div style={{ display: "flex", gap: sp(2), marginTop: sp(2) }}>
          <Button onClick={() => void save()} disabled={saving}>{saving ? t("catFormSaving") : form.id ? t("catActEdit") : t("catsNewBtn")}</Button>
          {form.id && <Button variant="ghost" onClick={() => setForm(EMPTY)}>{t("catFormCancel")}</Button>}
        </div>
      </section>

      {!cats && !err && <p style={{ color: ui.color.muted }}>{t("loading")}</p>}
      {cats && <Table columns={cols} rows={cats} empty={t("catsTableEmpty")} />}
    </AppShell>
  );
}
