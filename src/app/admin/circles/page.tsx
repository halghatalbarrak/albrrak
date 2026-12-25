"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { CircleRow } from "@/server/circles";
import { AppShell, Modal, RowMenu, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";

const PROGRAM_TEXT: Record<string, string> = { MARAQI: "maraqi", QAIDAH_MADANIYYAH: "civilBase", MUDDAKIR: "grpMuddakir", WEEKLY: "weekly" };
const total = (x: CircleRow): number => x.programCounts.reduce((s, p) => s + p.n, 0);

/** الحلقات (§٣): بطاقاتٌ لا يزيد ارتفاعها على ١٤٠، و«⋯» واحد، والتعطيل يُعرض قبل الحذف. */
export default function AdminCirclesPage() {
  const { me } = useMe();
  const t = useT("circlesList");
  const tn = useT("nav");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [circles, setCircles] = useState<CircleRow[] | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [slot, setSlot] = useState("");
  const [gender, setGender] = useState("");
  const [removing, setRemoving] = useState<CircleRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/admin/circles").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    setCircles(((await res.json()) as { circles?: CircleRow[] }).circles ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const manages = me?.roles?.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER") ?? false;
  const q = normalizeArabic(search);
  const shown = (circles ?? []).filter((x) =>
    (!slot || x.timeSlot === slot) && (!gender || x.gender === gender) &&
    (!q || normalizeArabic(x.nameAr).includes(q) || normalizeArabic(x.teacherName ?? "").includes(q)));

  const send = async (x: CircleRow, method: "PATCH" | "DELETE", body?: unknown) => {
    setBusy(true);
    setError(null);
    const res = await apiFetch(`/api/admin/circles/${x.id}`, { method, body }).catch(() => null);
    setBusy(false);
    setRemoving(null);
    if (res?.ok) { void load(); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/circles" title={circles ? `${t("title")} (${n(circles.length)})` : t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title") }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {error && <p className={c.error} role="alert">{error}</p>}
      {!circles && !failed && <div className={c.grid}>{[0, 1, 2].map((i) => <Skeleton key={i} height={130} />)}</div>}

      {circles && (
        <>
          <div className={c.head}>
            <input type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} />
            <select aria-label={t("slot")} value={slot} onChange={(e) => setSlot(e.target.value)}>
              <option value="">{t("allSlots")}</option>
              {["ASR", "MAGHRIB", "ISHA"].map((k) => <option key={k} value={k}>{t(`slot${k}`)}</option>)}
            </select>
            <select aria-label={t("gender")} value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="">{t("allGenders")}</option>
              {["MALE", "FEMALE"].map((k) => <option key={k} value={k}>{t(k)}</option>)}
            </select>
            {manages && <Link className={c.btnPrimary} href="/admin/circles/new">{t("add")}</Link>}
          </div>

          {shown.length === 0 ? <div className={`${c.card} ${c.empty}`}>{t("empty")}</div> : (
            <div className={c.grid}>
              {shown.map((x) => (
                <article key={x.id} className={`${c.card} ${c.fit}`} data-testid="circle-card">
                  <div className={c.cardTop}>
                    {manages ? <Link href={`/admin/unified?circle=${x.id}`}>{x.nameAr}</Link> : <span>{x.nameAr}</span>}
                    {manages && (
                      <RowMenu name={x.nameAr} groups={[
                        [{ label: t("open"), href: `/admin/unified?circle=${x.id}` }, { label: tn("tabArifs"), href: `/admin/arifs?circle=${x.id}` }, { label: t("edit"), href: `/admin/circles/${x.id}/edit` }],
                        [
                          { label: t(x.isDisabled ? "enable" : "disable"), onSelect: () => void send(x, "PATCH", { disabled: !x.isDisabled }) },
                          { label: t("remove"), onSelect: () => setRemoving(x), danger: true },
                        ],
                      ]} />
                    )}
                  </div>
                  <div className={c.line}>
                    {x.isDisabled && <span className={`${c.badge} ${c.no}`}>{t("disabled")}</span>}
                    <span className={c.badge}>{t(`slot${x.timeSlot}`)}</span>
                    <span className={c.badge}>{t(x.gender)}</span>
                    {x.teacherName || !manages
                      ? <span className={c.grow}>{x.teacherName ?? t("noTeacher")}</span>
                      : <Link className={c.link} href={`/admin/circles/${x.id}/edit`}>{t("assign")}</Link>}
                  </div>
                  <div className={c.line}>
                    <span>{fill(t("students"), { n: n(total(x)) })}</span>
                    {x.programCounts.map((p) => <span key={p.programKey} className={`${c.badge} ${c.ok}`}>{tn(PROGRAM_TEXT[p.programKey] ?? "maraqi")} {n(p.n)}</span>)}
                  </div>
                  <div className={c.line}><Link className={c.link} href={`/admin/circles/${x.id}/weakness`}>{t("weakness")}</Link></div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {removing && (
        <Modal open onClose={() => setRemoving(null)} title={fill(t("removeTitle"), { name: removing.nameAr })}
          footer={
            <>
              {!removing.isDisabled && <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void send(removing, "PATCH", { disabled: true })}>{t("disableInstead")}</button>}
              <button type="button" className={c.btnDanger} disabled={busy || total(removing) > 0} onClick={() => void send(removing, "DELETE")}>{t("removeAnyway")}</button>
              <button type="button" className={c.btn} onClick={() => setRemoving(null)}>{t("cancel")}</button>
            </>
          }>
          <div className={c.form}>
            {!removing.isDisabled && <p className={c.note}>{t("removeInstead")}</p>}
            {total(removing) > 0 && <p className={c.error} style={{ margin: 0 }}>{fill(t("removeStudents"), { n: n(total(removing)) })}</p>}
          </div>
        </Modal>
      )}
    </AppShell>
  );
}
