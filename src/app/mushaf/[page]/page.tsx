"use client";
/* eslint-disable @next/next/no-img-element -- صورة وجهٍ من CDN (WebP)؛ لا تحتاج next/image. */

import { fill } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { useFormat } from "@/i18n/useFormat";
import { AppShell, Card, Button, Skeleton, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";

interface FaceView { page: number; fromSurah: number; fromAyah: number; toSurah: number; toAyah: number; imageUrl: string }

export default function MushafPage() {
  const tp = useT("pages");
  const { formatAyah } = useFormat();
  const tMushaf = useT("mushaf");
  const { me } = useMe();
  const params = useParams<{ page: string }>();
  const page = Number(params.page);
  const [face, setFace] = useState<FaceView | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFace(null); setErr(null);
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    if (!session) { window.location.href = "/login"; return; }
    const res = await fetch(`/api/mushaf/faces/${page}`, { headers: { authorization: `Bearer ${session.access_token}` } });
    if (!res.ok) { setErr(tp("pageLoadFailed")); return; }
    setFace((await res.json()) as FaceView);
  }, [page, tp]);

  useEffect(() => { void load(); }, [load]);

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/mushaf"
      title={fill(tp("mushafPageTitle"), { p0: page })} crumbs={[{ label: tp("home"), href: "/" }, { label: tp("mushaf") }, { label: fill(tp("pageN"), { p0: page }) }]}>

      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      {!err && !face && <Skeleton height={420} width="min(92vw, 400px)" />}

      {face && (
        <>
          <Card style={{ marginBottom: sp(4), display: "flex", alignItems: "center", justifyContent: "space-between", gap: sp(3), flexWrap: "wrap" }}>
            <span>{formatAyah(face.fromSurah, face.fromAyah, face.toSurah, face.toAyah)}</span>
            <div style={{ display: "flex", gap: sp(2) }}>
              <Link href={`/mushaf/${Math.max(1, page - 1)}`}><Button variant="ghost" size="sm">{tMushaf("prevFace")}</Button></Link>
              <Link href={`/mushaf/${Math.min(604, page + 1)}`}><Button variant="ghost" size="sm">{tMushaf("nextFace")}</Button></Link>
            </div>
          </Card>
          <div style={{ width: "min(92vw, 400px)", border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md, overflow: "hidden", background: ui.color.surface }}>
            <img src={face.imageUrl} alt={fill(tp("mushafFaceAlt"), { p0: page })} style={{ width: "100%", display: "block" }} />
          </div>
        </>
      )}
    </AppShell>
  );
}
