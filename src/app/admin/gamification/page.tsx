"use client";

import { useDataText } from "@/i18n/useDataText";
import { useEffect, useMemo, useState } from "react";
import type { JourneyView } from "@/server/gamification/journey";
import type { GamiStudent } from "@/server/gamification/students";
import { Journey } from "@/components/Journey";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { fill, num } from "@/lib/ui-format";
import { useAdminMode } from "@/lib/useAdminMode";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import s from "../report/journey.module.css";
import { GamificationSettings } from "./_Settings";

/** «التلعيب»: الطلاب ومرحلة كلٍّ منهم، والضغط على الاسم يفتح شاشة رحلته نفسها للعرض. والإعدادات لمن يملكها خلف زرّها. */
export default function GamificationPage() {
  const td = useDataText();
  const { me, loading } = useMe();
  const t = useT("gamification");
  const locale = useLocale();
  const { mode, modes } = useAdminMode({ roles: me?.roles ?? [], muddakirStaff: me?.muddakirStaff });
  const asked = modes.length > 1 ? mode : null;
  const [rows, setRows] = useState<GamiStudent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [search, setSearch] = useState("");
  const [circle, setCircle] = useState("");
  const { id: openId, open, close } = useOpenInUrl("student");
  const { id: settings, open: openSettings, close: closeSettings } = useOpenInUrl("settings");
  const canSet = !!me?.roles.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER");

  useEffect(() => {
    if (loading) return;
    let live = true;
    setFailed(false);
    apiFetch(`/api/gamification/students${asked ? `?mode=${asked}` : ""}`)
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return ((await r.json()) as { students: GamiStudent[] }).students; })
      .then((x) => { if (live) setRows(x); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [loading, asked, again]);

  const circles = useMemo(() => [...new Map((rows ?? []).flatMap((r) => (r.circleId ? [[r.circleId, r.circleName!] as const] : [])))].sort((a, b) => a[1].localeCompare(b[1], "ar")), [rows]);
  const q = normalizeArabic(search);
  const shown = (rows ?? []).filter((r) => (!circle || r.circleId === circle) && (!q || normalizeArabic(r.name).includes(q)));
  const stage = ({ stage: x }: GamiStudent) => (!x ? t("noStage") : x.kind === "NAME" ? td(x.name) : fill(t(`st${x.kind}`), { n: "n" in x ? num(x.n, locale) : "" }));

  const student = rows?.find((r) => r.id === openId) ?? null;
  const showSettings = canSet && !!settings;
  const inside = showSettings || !!student;
  useListPlace(inside);

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/admin/gamification"
      title={t("adminTitle")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("adminTitle") }]}>
      {failed && <p className={m.error}>{t("journeyErrLoad")} <button type="button" className={m.btn} onClick={() => setAgain((n) => n + 1)}>{t("journeyRetry")}</button></p>}
      {!rows && !failed && <Skeleton height={320} />}
      {inside && (
        <header className={s.bar}>
          <button type="button" className={m.btn} onClick={showSettings ? closeSettings : close}>{t("back")}</button>
          <h2>{showSettings ? t("settings") : student!.name}</h2>
        </header>
      )}
      {showSettings ? <GamificationSettings /> : student && <StudentJourney key={student.id} id={student.id} />}
      {rows && (
        <div hidden={inside} data-testid="gami-list">
          <div className={m.head}>
            <input type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} />
            {circles.length > 1 && (
              <select aria-label={t("circle")} value={circle} onChange={(e) => setCircle(e.target.value)}>
                <option value="">{t("allCircles")}</option>
                {circles.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            )}
            <span className={s.muted}>{fill(t("studentsCount"), { n: num(shown.length, locale) })}</span>
            {canSet && <button type="button" className={m.btn} style={{ minHeight: 44 }} data-testid="gami-settings" onClick={() => openSettings("1")}>{t("settings")}</button>}
          </div>
          {shown.length === 0 && <p className={m.empty}>{t(rows.length ? "noMatch" : "noStudents")}</p>}
          <div className={s.list}>
            {shown.map((r) => (
              <button key={r.id} type="button" className={`${s.item} ${s.name}`} data-testid="gami-student" onClick={() => open(r.id)}>
                <span>{r.name}{r.circleName && <small style={{ display: "block", maxWidth: "none", textAlign: "start" }}>{r.circleName}</small>}</span>
                <b className={`${m.badge} ${r.stage ? m.ok : ""}`} style={{ whiteSpace: "normal" }}>{stage(r)}</b>
              </button>
            ))}
          </div>
        </div>
      )}
    </AppShell>
  );
}

function StudentJourney({ id }: { id: string }) {
  const t = useT("gamification");
  const [data, setData] = useState<JourneyView | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch(`/api/gamification/students/${id}`)
      .then((r) => (r.ok ? (r.json() as Promise<JourneyView>) : Promise.reject(new Error(String(r.status)))))
      .then((x) => { if (live) setData(x); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id, again]);
  if (failed) return <p className={m.error}>{t("journeyErrLoad")} <button type="button" className={m.btn} onClick={() => setAgain((n) => n + 1)}>{t("journeyRetry")}</button></p>;
  return data ? <article data-testid="gami-journey"><Journey data={data} studentId={id} /></article> : <Skeleton height={320} />;
}
