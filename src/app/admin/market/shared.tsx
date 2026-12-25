"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Input, Field, ui, sp, Select } from "@/components/ui";
import { compressImage } from "@/lib/compress-image";
import { useT } from "@/i18n/useT";
import { call } from "@/components/baydar/client";
import type { MarketPricing } from "@/lib/market-price";
import { usePrice } from "./price";

export interface Item {
  id: string;
  nameAr: string;
  descriptionAr: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePoints: number;
  stock: number | null;
  sortOrder: number;
  categoryId: string | null;
  scope: "ALL" | "CIRCLES" | "MUDDAKIR";
  priceRiyal: number | null;
  /** خاصّةٌ بطالبٍ أو حلقة. */
  only: string | null;
  active: boolean;
}

export interface Category { id: string; nameAr: string; sortOrder: number; active: boolean }

const EMPTY = {
  id: "", nameAr: "", descriptionAr: "", stock: "", imageUrl: "",
  imageUrls: [] as string[], sortOrder: "0", categoryId: "", scope: "ALL" as "ALL" | "CIRCLES" | "MUDDAKIR",
};

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export const LIST = "/admin/market";

export function itemToForm(item: Item): typeof EMPTY {
  return {
    id: item.id, nameAr: item.nameAr, descriptionAr: item.descriptionAr,
    stock: item.stock == null ? "" : String(item.stock),
    imageUrl: item.imageUrl ?? "", imageUrls: item.imageUrls ?? [],
    sortOrder: String(item.sortOrder ?? 0), categoryId: item.categoryId ?? "",
    scope: item.scope ?? "ALL",
  };
}

export function MarketForm({ initial }: { initial: Item | null }) {
  const t = useT("market");
  const router = useRouter();
  const [form, setForm] = useState<typeof EMPTY>(initial ? itemToForm(initial) : EMPTY);
  const [pricing, setPricing] = useState<MarketPricing | null>(null);
  const price = usePrice({ riyal: initial?.priceRiyal ?? null, points: initial?.pricePoints ?? null }, pricing);
  useEffect(() => { void call<{ pricing: MarketPricing }>("/api/admin/market/settings").then((r) => setPricing(r.data?.pricing ?? null)); }, []);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cats, setCats] = useState<Category[]>([]);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      const tok = await token();
      if (!tok) return;
      const res = await fetch("/api/admin/market/categories", { headers: { authorization: `Bearer ${tok}` } });
      if (res.ok) {
        const data = (await res.json()) as { categories: Category[] };
        setCats((data.categories ?? []).filter((c) => c.active || (initial?.categoryId === c.id)));
      }
    })();
  }, [initial?.categoryId]);

  async function uploadImage(file: File) {
    setUploading(true); setUploadErr(null);
    try {
      // ضغط الصورة في العميل (تصغيرٌ حتى ٨٠٠×٨٠٠)
      const compressed = await compressImage(file, 800, 0.82);
      const tok = await token();
      if (!tok) return;
      const fd = new FormData();
      fd.append("image", compressed, file.name);
      const res = await fetch("/api/admin/market/images", {
        method: "POST", headers: { authorization: `Bearer ${tok}` }, body: fd,
      });
      if (!res.ok) { setUploadErr(t("formImageUploadError")); return; }
      const { url } = (await res.json()) as { url: string };
      setForm((f) => ({ ...f, imageUrls: [...f.imageUrls.filter(Boolean), url].slice(0, 4) }));
    } catch { setUploadErr(t("formImageUploadError")); }
    finally { setUploading(false); }
  }

  async function save() {
    const tok = await token();
    if (!tok) return;
    setSaving(true); setErr(null);
    const body = {
      ...(form.id ? { id: form.id } : {}),
      nameAr: form.nameAr.trim(),
      descriptionAr: form.descriptionAr.trim(),
      ...price.body,
      stock: form.stock.trim() === "" ? null : Number(form.stock),
      imageUrl: form.imageUrl.trim() || null,
      imageUrls: form.imageUrls.filter(Boolean),
      sortOrder: Number(form.sortOrder) || 0,
      categoryId: form.categoryId.trim() || null,
      scope: form.scope,
    };
    const res = await fetch("/api/admin/market", {
      method: form.id ? "PATCH" : "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    });
    if (res.ok) { router.push(LIST); }
    else { const j = (await res.json().catch(() => ({}))) as { error?: string }; setErr(j.error ?? t("errSave")); setSaving(false); }
  }

  return (
    <section style={{ background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, padding: sp(4), maxWidth: 800 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: sp(3) }}>
        <Field label={t("formName")}>
          <Input value={form.nameAr} onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))} placeholder={t("formNamePlaceholder")} />
        </Field>
        {price.fields}
        {price.hint && <div style={{ gridColumn: "1 / -1" }}>{price.hint}</div>}
        <Field label={t("formStock")}>
          <Input type="number" value={form.stock} onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))} placeholder={t("formStockPlaceholder")} />
        </Field>
        <Field label={t("formSortOrder")}>
          <Input type="number" value={form.sortOrder} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} />
        </Field>
        <Field label={t("formCategory")}>
          <Select value={form.categoryId} onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}>
            <option value="">{t("formCategoryNone")}</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
          </Select>
        </Field>
        <Field label={t("showTo")}>
          {initial?.only ? <p style={{ margin: 0, minHeight: 42, display: "flex", alignItems: "center" }}>{initial.only}</p> : <Select value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value as typeof form.scope }))}>
            <option value="ALL">{t("scopeAll")}</option>
            <option value="CIRCLES">{t("scopeCircles")}</option>
            <option value="MUDDAKIR">{t("scopeMuddakir")}</option>
          </Select>}
        </Field>
        <Field label={t("formDescription")} style={{ gridColumn: "1 / -1" }}>
          <Input value={form.descriptionAr} onChange={(e) => setForm((f) => ({ ...f, descriptionAr: e.target.value }))} placeholder={t("formDescriptionPlaceholder")} />
        </Field>
        <Field label={t("formImageUrl")} style={{ gridColumn: "1 / -1" }}>
          <Input value={form.imageUrl} onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))} placeholder={t("formImageUrlPlaceholder")} style={{ direction: "ltr" }} />
        </Field>
      </div>

      {/* رفع صور متعدّدة */}
      <div style={{ marginTop: sp(3) }}>
        <div style={{ fontWeight: 600, marginBottom: sp(1) }}>{t("formImages")}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: sp(2), marginBottom: sp(2) }}>
          {form.imageUrls.map((url, idx) => (
            <div key={url} style={{ position: "relative", width: 72, height: 72 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" width={72} height={72} style={{ objectFit: "contain", borderRadius: ui.radius.sm, border: `1px solid ${ui.color.border}` }} />
              <button
                onClick={() => setForm((f) => ({ ...f, imageUrls: f.imageUrls.filter((_, i) => i !== idx) }))}
                style={{ position: "absolute", top: 2, left: 2, background: ui.color.danger, color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 11, padding: "1px 4px" }}
              >{t("formImageRemove")}</button>
            </div>
          ))}
        </div>
        {form.imageUrls.length < 4 && (
          <>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage(f); e.target.value = ""; }}
            />
            <Button variant="ghost" size="sm" style={{ minHeight: 44 }} disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? t("formImageUploading") : t("formImageUpload")}
            </Button>
          </>
        )}
        {uploadErr && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, margin: `${sp(1)} 0 0` }}>{uploadErr}</p>}
      </div>

      {err && <p style={{ color: ui.color.danger, marginTop: sp(2) }}>{err}</p>}
      <div style={{ display: "flex", gap: sp(2), marginTop: sp(3) }}>
        <Button onClick={() => void save()} disabled={saving}>{saving ? t("formSaving") : form.id ? t("formSaveEdit") : t("formAdd")}</Button>
        <Button variant="ghost" onClick={() => router.push(LIST)}>{t("formCancel")}</Button>
      </div>
    </section>
  );
}
