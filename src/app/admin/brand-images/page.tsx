"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import type { BrandAssetRow } from "@/server/brand-assets";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import type { BrandImagesKey } from "@/i18n/ar/brand-images";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { BRAND_ASSETS, type BrandAssetKey } from "@/lib/brand-assets";
import { fill } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import s from "./brand-images.module.css";

const ACCEPT = "image/webp,image/png,image/jpeg";
type Note = { key: BrandAssetKey; ok: boolean; text: string };
const textKey = (kind: "name" | "place", key: BrandAssetKey) => `${kind}_${key.replace(".", "_")}` as BrandImagesKey;

/** «صور المنصة»: استبدال كلّ صورةٍ أو إعادة أصليّتها. للمشرف العام وحده. */
export default function BrandImagesPage() {
  const { me } = useMe();
  const t = useT("brandImages");
  const [rows, setRows] = useState<BrandAssetRow[] | null>(null);
  const [failed, setFailed] = useState<"noPermission" | "loadFailed" | null>(null);
  const [busy, setBusy] = useState<BrandAssetKey | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/admin/brand-assets").catch(() => null);
    if (res?.ok) setRows(((await res.json()) as { assets: BrandAssetRow[] }).assets);
    else setFailed(res?.status === 401 || res?.status === 403 ? "noPermission" : "loadFailed");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = async (key: BrandAssetKey, file: File | null) => {
    setBusy(key); setNote(null);
    const form = new FormData();
    if (file) { form.set("key", key); form.set("image", file); }
    const res = await apiFetch("/api/admin/brand-assets", file ? { method: "POST", body: form } : { method: "DELETE", body: { key } }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { error?: string; opaque?: boolean } | null | undefined;
    setBusy(null);
    if (!res?.ok) { setNote({ key, ok: false, text: j?.error ?? t("failed") }); return; }
    setNote({ key, ok: true, text: file ? `${t("saved")}${j?.opaque ? ` ${t("opaque")}` : ""}` : t("restored") });
    await load();
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/brand-images" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title") }]}>
      {failed && <p className={c.error}>{t(failed)} {failed === "loadFailed" && <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button>}</p>}
      {!rows && !failed && <Skeleton height={240} />}
      {rows && (
        <>
          <p className={c.note} style={{ marginBottom: 12 }}>{t("intro")}<br /><b>{t("living")}</b></p>
          <div className={s.grid}>
            {rows.map((r) => {
              const shape = BRAND_ASSETS[r.key].shape, name = t(textKey("name", r.key));
              return (
                <section key={r.key} className={c.card} data-testid="brand-card" data-key={r.key}>
                  <div className={s.preview}><Image src={r.src} width={r.width} height={r.height} sizes="280px" alt={name} /></div>
                  <b>{name}</b>
                  <span className={c.sub}>{t(textKey("place", r.key))}</span>
                  <span className={c.sub}>{fill(t("size"), { w: String(r.needWidth), h: String(r.needHeight) })}</span>
                  {shape !== "door" && <span className={c.sub}>{t(shape === "map" ? "mapNote" : "needAlpha")}</span>}
                  {r.replaced && <span className={`${c.badge} ${c.ok}`} style={{ alignSelf: "flex-start" }}>{t("replaced")}</span>}
                  {note?.key === r.key && <p role={note.ok ? "status" : "alert"} className={note.ok ? c.note : c.error} style={{ margin: 0 }}>{note.text}</p>}
                  <div className={c.acts}>
                    <label className={`${c.btnPrimary} ${s.pick}`} aria-disabled={busy !== null}>
                      {t(busy === r.key ? "busy" : "replace")}
                      <input type="file" accept={ACCEPT} disabled={busy !== null} aria-label={`${t("replace")}: ${name}`}
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void send(r.key, f); }} />
                    </label>
                    {r.replaced && <button type="button" className={c.btn} disabled={busy !== null} onClick={() => void send(r.key, null)}>{t("restore")}</button>}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </AppShell>
  );
}
