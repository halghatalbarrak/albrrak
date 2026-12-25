"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import s from "@/components/baydar/baydar.module.css";
import { call } from "@/components/baydar/client";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { riyalOf } from "@/lib/market-price";
import { useMe } from "@/lib/useMe";

/** وليّ الأمر يهدي: لابنه، أو لحلقة، أو لكلّ الطلاب. لا تظهر الهدية قبل قبول الإدارة، وهي تحدّد نقاطها. */
export default function NewGiftPage() {
  const t = useT("market");
  const { me } = useMe();
  const router = useRouter();
  const [kids, setKids] = useState<{ studentId: string; name: string }[] | null>(null);
  const [circles, setCircles] = useState<{ id: string; nameAr: string }[]>([]);
  const [form, setForm] = useState({ nameAr: "", riyal: "", stock: "1", imageUrl: "", to: "child", child: "", circle: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("studentId");
    void Promise.all([call<{ students?: { studentId: string; name: string }[] }>("/api/me/guarded"), call<{ circles?: { id: string; nameAr: string }[] }>("/api/market/gifts")]).then(([k, c]) => {
      const list = k.data?.students ?? [];
      setKids(list); setCircles(c.data?.circles ?? []);
      setForm((f) => ({ ...f, child: list.find((x) => x.studentId === asked)?.studentId ?? list[0]?.studentId ?? "" }));
    });
  }, []);

  const send = async () => {
    setBusy(true); setError(null);
    const r = await call("/api/market/gifts", { method: "POST", body: {
      nameAr: form.nameAr, priceRiyal: riyalOf(form.riyal), stock: Number(form.stock), imageUrl: form.imageUrl.trim() || null,
      targetStudentId: form.to === "child" ? form.child : null, circleId: form.to === "circle" ? form.circle : null,
    } });
    if (r.data) { router.push("/bidder"); return; }
    setBusy(false); setError(r.error ?? t("errSave"));
  };
  const incomplete = !form.nameAr.trim() || (form.to === "circle" && !form.circle);

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/bidder" title={t("giftNew")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbBaydar"), href: "/bidder" }, { label: t("giftNew") }]}>
      {!kids ? <Skeleton height={320} /> : !kids.length ? <p className={m.empty}>{t("noGuardianChildren")}</p> : (
        <div className={s.box} style={{ maxWidth: 560 }}>
          <label className={m.field}>{t("giftName")}<input value={form.nameAr} maxLength={80} onChange={(e) => set({ nameAr: e.target.value })} /></label>
          <label className={m.field}>{t("forWhom")}
            <select value={form.to} onChange={(e) => set({ to: e.target.value })}><option value="child">{t("toChild")}</option><option value="circle">{t("toCircle")}</option><option value="all">{t("toAll")}</option></select>
          </label>
          {form.to === "child" && kids.length > 1 && <label className={m.field}>{t("guardianRequestStudent")}<select value={form.child} onChange={(e) => set({ child: e.target.value })}>{kids.map((k) => <option key={k.studentId} value={k.studentId}>{k.name}</option>)}</select></label>}
          {form.to === "circle" && <label className={m.field}>{t("circle")}<select value={form.circle} onChange={(e) => set({ circle: e.target.value })}><option value="">{t("pickCircle")}</option>{circles.map((c) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}</select></label>}
          <div className={m.two}>
            <label className={m.field}>{t("riyalOptional")}<input type="number" min="0" inputMode="decimal" value={form.riyal} onChange={(e) => set({ riyal: e.target.value })} /></label>
            <label className={m.field}>{t("quantity")}<input type="number" min="1" inputMode="numeric" value={form.stock} onChange={(e) => set({ stock: e.target.value })} /></label>
          </div>
          <label className={m.field}>{t("formImageUrl")}<input value={form.imageUrl} dir="ltr" placeholder="https://…" onChange={(e) => set({ imageUrl: e.target.value })} /></label>
          <p className={m.note}>{t("giftNote")}</p>
          {error && <p role="alert" className={m.error}>{error}</p>}
          <div className={s.acts}>
            <button type="button" className={m.btnPrimary} disabled={busy || incomplete} onClick={() => void send()}>{t("giftSend")}</button>
            <button type="button" className={m.btn} onClick={() => router.push("/bidder")}>{t("formCancel")}</button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
