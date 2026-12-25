"use client";

import { useEffect, useState } from "react";
import { StudentJourney } from "@/components/StudentJourney";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { useMe } from "@/lib/useMe";

/** رحلة كلّ ابنٍ في الحلقات كما يراها هو، والتبديل بينهم من أعلاها. الحافظ لا تُعرض رحلته لوليّه، والمنع من الخادم. */
export default function GuardianJourneyPage() {
  const { me } = useMe();
  const t = useT("gamification");
  const [kids, setKids] = useState<{ studentId: string; name: string }[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    apiFetch("/api/me/guarded").then(async (r) => { if (!r.ok) throw new Error(String(r.status)); const { students } = (await r.json()) as { students: { studentId: string; name: string; hafiz: boolean }[] }; setHidden(students.some((x) => x.hafiz)); setKids(students.filter((x) => !x.hafiz)); }).catch(() => setFailed(true));
  }, []);
  const id = picked ?? kids?.[0]?.studentId;
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/guardian/journey"
      title={t("childrenJourney")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("childrenJourney") }]}>
      {failed ? <p className={m.error}>{t("journeyErrLoad")}</p> : !kids ? <Skeleton height={320} /> : !id ? <p className={m.empty}>{t(hidden ? "hafizJourneyHidden" : "noChildren")}</p> : (
        <>
          {kids.length > 1 && (
            <div role="group" aria-label={t("pickChild")} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              {kids.map((k) => <button key={k.studentId} type="button" className={k.studentId === id ? m.btnPrimary : m.btn} style={{ minHeight: 44 }} aria-pressed={k.studentId === id} onClick={() => setPicked(k.studentId)}>{k.name}</button>)}
            </div>
          )}
          {hidden && <p style={{ color: "var(--color-muted)", margin: "0 0 12px" }}>{t("hafizJourneyHidden")}</p>}
          <StudentJourney key={id} id={id} reports="/guardian" />
        </>
      )}
    </AppShell>
  );
}
