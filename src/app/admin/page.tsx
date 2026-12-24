"use client";

import { AbsenceReviewBanner } from "@/components/AbsenceReviewBanner";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { AdminHomeData } from "@/server/admin-home";
import { apiFetch } from "@/lib/api-fetch";
import { useMe } from "@/lib/useMe";
import { clock, fill, weekday } from "@/lib/ui-format";
import { fmtDate } from "@/lib/format";
import { AppShell, Skeleton } from "@/components/ui";
import { useT, useLocale } from "@/i18n/useT";
import { UploadTable } from "./_home/UploadTable";
import { Baydar, CirclesCompare, CirclesToday, FollowUp, Kpis, MuddakirToday, NearestKhatmah, NextEvent, Notes, Programs, Requests, Stars, Today, Week } from "./_home/Sections";
import s from "./_home/home.module.css";

const REFRESH_MS = 5 * 60_000;

/** رئيسيّة الإدارة (§٢): كلّ الأقسام ظاهرة بترتيبها، بلا ضغط زرّ. */
export default function AdminHomePage() {
  const { me } = useMe();
  const t = useT("adminHome");
  const [data, setData] = useState<AdminHomeData | null>(null);
  const [error, setError] = useState<"needLogin" | "loadFailed" | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/api/admin/home");
      if (res.ok) { setData((await res.json()) as AdminHomeData); setError(null); }
      else setError(res.status === 401 ? "needLogin" : "loadFailed");
    } catch { setError("loadFailed"); }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin" title={t("title")} crumbs={[{ label: t("crumb") }]}>
      {error && (
        <p role="alert" className={s.empty}>{t(error)} <button type="button" className={`${s.btn} ${s.small}`} onClick={() => void load()}>{t("retry")}</button></p>
      )}
      <AbsenceReviewBanner />
      {!data ? !error && <Loading /> : (
        <div className={s.grid}>
          <Hero data={data} name={me?.name ?? ""} />
          <Today data={data} />
          <Quick />
          <Kpis data={data} />
          <UploadTable data={data} onChanged={() => void load()} canEdit={!!me?.roles.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER")} />
          <CirclesToday data={data} />
          <CirclesCompare data={data} />
          <FollowUp data={data} />
          <MuddakirToday data={data} />
          <NearestKhatmah data={data} />
          <Programs data={data} />
          <Stars data={data} />
          <NextEvent data={data} />
          <Requests data={data} />
          <Notes data={data} />
          <Week data={data} />
          <Baydar data={data} />
        </div>
      )}
    </AppShell>
  );
}

function Hero({ data, name }: { data: AdminHomeData; name: string }) {
  const t = useT("adminHome");
  const locale = useLocale();
  return (
    <div className={s.hero}>
      <div>
        <h2>{fill(t("greeting"), { name })}</h2>
        <div className={s.muted}>{weekday(data.today, locale)} {fmtDate(data.today, locale)} · {fill(t("updatedAt"), { time: clock(data.now, locale) })}</div>
      </div>
    </div>
  );
}

function Quick() {
  const t = useT("adminHome");
  return (
    <nav className={`${s.quick} ${s.full}`} aria-label={t("title")}>
      <Link className={s.btnPrimary} href="/admin/unified">{t("qaUnified")}</Link>
      <Link className={s.btn} href="/admin/attendance">{t("qaAttendance")}</Link>
      <Link className={s.btn} href="/admin/students/new">{t("qaAddStudent")}</Link>
      <Link className={s.btn} href="/admin/report">{t("qaReport")}</Link>
    </nav>
  );
}

function Loading() {
  return (
    <div className={s.grid}>
      <div className={s.kpis}>{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={96} />)}</div>
      <div className={s.full}><Skeleton height={220} /></div>
      <div className={s.s8}><Skeleton height={200} /></div>
      <div className={s.s4}><Skeleton height={200} /></div>
    </div>
  );
}
