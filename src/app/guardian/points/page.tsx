"use client";

import { useEffect, useState } from "react";
import { PointsStatement } from "@/components/points/PointsStatement";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

/** كشف كلّ ابنٍ كما يراه هو. كشف الحافظ لا يُعرض لوليّه، والمنع من الخادم. */
export default function GuardianPointsPage() {
  const { me } = useMe();
  const t = useT("points");
  const { data, state, retry } = useLoad<{ students: { studentId: string; name: string; hafiz: boolean }[] }>("/api/me/guarded");
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { setPicked(new URLSearchParams(window.location.search).get("child")); }, []);
  const kids = data?.students.filter((x) => !x.hafiz) ?? [], hidden = data?.students.some((x) => x.hafiz);
  const id = kids.find((k) => k.studentId === picked)?.studentId ?? kids[0]?.studentId;
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/guardian"
      title={t("childTitle")} crumbs={[{ label: t("home"), href: "/" }, { label: t("childTitle") }]}>
      {!data ? state === "failed" ? <p role="alert" className={m.error}>{t("loadFailed")} <button type="button" className={m.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={320} /> : (
        <>
          {kids.length > 1 && (
            <div role="group" aria-label={t("pickChild")} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              {kids.map((k) => <button key={k.studentId} type="button" className={k.studentId === id ? m.btnPrimary : m.btn} style={{ minHeight: 44 }} aria-pressed={k.studentId === id} onClick={() => setPicked(k.studentId)}>{k.name}</button>)}
            </div>
          )}
          {hidden && <p className={m.note} style={{ marginBottom: 12 }}>{t("hafizHidden")}</p>}
          {id ? <PointsStatement key={id} child={id} /> : !hidden && <p className={m.empty}>{t("noChildren")}</p>}
        </>
      )}
    </AppShell>
  );
}
