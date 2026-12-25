"use client";

import { useSide } from "@/lib/useAdminMode";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { JourneyListRow } from "@/server/student-journey";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { fill, num } from "@/lib/ui-format";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import { useLocale, useT } from "@/i18n/useT";
import { StudentFile } from "./_StudentFile";
import s from "./journey.module.css";

/** تقرير مسيرة الطالب: الأسماء تحت بعض، والضغط على الاسم يفتح ملفّه صفحةً كاملةً من أعلاها، والرجوع إلى المكان نفسه. */
export default function JourneyPage() {
  const { me } = useMe();
  const { side, q: sideQ } = useSide();
  const t = useT("journey");
  const locale = useLocale();
  const [rows, setRows] = useState<JourneyListRow[] | null>(null);
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [circle, setCircle] = useState("");
  const { id: openId, open, close } = useOpenInUrl("student");

  const load = useCallback(async () => {
    setFailed(false);
    const res = await apiFetch(`/api/student-journey${sideQ}`).catch(() => null);
    if (res?.ok) setRows(((await res.json()) as { students: JourneyListRow[] }).students);
    else if (res?.status === 401 || res?.status === 403) router.replace("/admin/report/today"); // ليست له المسيرة: ملخّص يومه كما كان
    else setFailed(true);
  }, [router, sideQ]);
  useEffect(() => { void load(); }, [load]);

  const circles = useMemo(() => [...new Map((rows ?? []).flatMap((r) => (r.circleId ? [[r.circleId, r.circleName!] as const] : [])))].sort((a, b) => a[1].localeCompare(b[1], "ar")), [rows]);
  const q = normalizeArabic(search);
  const shown = (rows ?? []).filter((r) => (!circle || r.circleId === circle) && (!q || normalizeArabic(r.name).includes(q)));

  const student = rows?.find((r) => r.id === openId) ?? null;
  useListPlace(!!student);

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={side === "muddakir" ? "/admin/muddakir/journey" : "/admin/report"} title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbFollow") }, { label: t("title") }]}>
      {failed && <p className={m.error}>{t("loadFailed")} <button type="button" className={m.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {!rows && !failed && <Skeleton height={320} />}
      {student && (
        <article data-testid="student-page">
          <header className={s.bar}>
            <button type="button" className={m.btn} onClick={close}>{t("back")}</button>
            <h2>{student.name}</h2>
          </header>
          <StudentFile key={student.id} id={student.id} canReveal={!!me?.roles.includes("SUPER_ADMIN")} />
        </article>
      )}
      {rows && (
        <div hidden={!!student} data-testid="journey-list">
          <div className={m.head}>
            <input type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} />
            {circles.length > 1 && (
              <select aria-label={t("circle")} value={circle} onChange={(e) => setCircle(e.target.value)}>
                <option value="">{t("allCircles")}</option>
                {circles.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            )}
            <span className={s.muted}>{fill(t("count"), { n: num(shown.length, locale) })}</span>
          </div>
          {shown.length === 0 && <p className={m.empty}>{t(rows.length ? "noMatch" : "empty")}</p>}
          <div className={s.list}>
            {shown.map((r) => (
              <button key={r.id} type="button" className={`${s.item} ${s.name}`} data-testid="journey-student" onClick={() => open(r.id)}>
                <span>{r.name}</span><small>{r.circleName ?? t("missing")} ›</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </AppShell>
  );
}
