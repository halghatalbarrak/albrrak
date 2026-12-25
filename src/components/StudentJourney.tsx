"use client";

import { useEffect, useState } from "react";
import { Journey } from "@/components/Journey";
import { Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import type { JourneyView } from "@/server/gamification/journey";

/** رحلة طالبٍ لمن يشاهدها غيره: وليّه، ومعلّمه، والإدارة. */
export function StudentJourney({ id, reports }: { id: string; reports?: string }) {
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
  return data ? <article data-testid="gami-journey"><Journey data={data} studentId={id} reports={reports} /></article> : <Skeleton height={320} />;
}
