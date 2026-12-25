"use client";

import { useSide } from "@/lib/useAdminMode";
import { useState } from "react";
import Link from "next/link";
import type { PlacementBoard, PlacementCandidate } from "@/server/circle-placement";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { clock, fill, fullDate, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "./placement.module.css";

/** تسكين من بقيت له الحلقة: معلّم الحلقة في حلقته، ومدير المدّكر لطلاب المدّكر، والإدارة. */
export default function PlacementPage() {
  const { me } = useMe();
  const { base, q: sideQ } = useSide();
  const t = useT("placement"), nav = useT("nav");
  const locale = useLocale();
  const { data, state, retry } = useLoad<PlacementBoard>(`/api/placement${sideQ}`);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const place = async (x: PlacementCandidate, circleId: string) => {
    setBusy(x.studentId); setError(null); setDone(null);
    const res = await apiFetch("/api/placement", { method: "POST", body: { studentId: x.studentId, circleId } }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { error?: string; circleName?: string } | null | undefined;
    setBusy(null);
    if (res?.ok) { setDone(fill(t("placed"), { x: x.name, c: j?.circleName ?? "" })); retry(); } else setError(j?.error ?? t("failed"));
  };
  const about = (x: PlacementCandidate) => [x.age === null ? null : fill(t("years"), { n: num(x.age, locale) }), t(x.program)].filter(Boolean).join(" · ");
  const stamp = (iso: string) => `${fullDate(makkahDayDate(new Date(iso)), locale).hijri} ${clock(iso, locale)}`;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={`${base}/placement`} title={t("title")} crumbs={[{ label: nav("home"), href: "/" }, { label: t("title") }]}>
      {done && <p className={`${c.note} ${s.gap}`} role="status">{done}</p>}
      {error && <p className={c.error} role="alert">{error}</p>}
      {state === "failed" && !data && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {!data && state === "loading" && <Skeleton height={240} />}
      {data && (
        <div className={c.form}>
          <p className={c.note}>{t("intro")}</p>
          <h2 className={s.title}>{fill(t("waiting"), { n: num(data.waiting.length, locale) })}</h2>
          {data.waiting.length === 0 && <p className={c.empty}>{t("noneWaiting")}</p>}
          <div className={s.grid}>
            {data.waiting.map((x) => {
              const circles = data.circles.filter((y) => y.gender === x.gender && (y.own || x.program === "MUDDAKIR"));
              const chosen = circles.length === 1 ? circles[0].id : pick[x.studentId] ?? "";
              return (
                <section key={x.studentId} className={c.card} data-testid="place-row">
                  <b className={s.name}>{x.name}</b>
                  <span className={c.sub}>{about(x)}</span>
                  {circles.length > 1 && (
                    <label className={c.field}>{t("circle")}
                      <select value={chosen} onChange={(e) => setPick((p) => ({ ...p, [x.studentId]: e.target.value }))}>
                        <option value="">{t("pick")}</option>
                        {circles.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                      </select>
                    </label>
                  )}
                  <button type="button" className={`${c.btnPrimary} ${s.tap}`} disabled={!chosen || busy !== null} onClick={() => void place(x, chosen)}>
                    {circles.length === 1 ? fill(t("place"), { x: circles[0].name }) : t("placeShort")}
                  </button>
                </section>
              );
            })}
          </div>

          {data.position.length > 0 && (
            <>
              <h2 className={s.title}>{fill(t("position"), { n: num(data.position.length, locale) })}</h2>
              <div className={s.grid}>
                {data.position.map((x) => (
                  <section key={x.studentId} className={c.card} data-testid="position-row">
                    <b className={s.name}>{x.name}</b>
                    <span className={c.sub}>{about(x)} · {x.circleName}</span>
                    <Link className={`${c.btn} ${s.tap}`} href={`/admin/students/${x.studentId}/placement`}>{t("setPosition")}</Link>
                  </section>
                ))}
              </div>
            </>
          )}

          {data.recent.length > 0 && (
            <section className={c.card} data-testid="place-log">
              <h2>{t("recent")}</h2>
              {data.recent.map((x) => <div key={x.studentId + x.at} className={s.log}><b>{x.name}</b> · {x.circleName}<br /><span className={c.sub}>{fill(t("by"), { x: x.by, d: stamp(x.at) })}</span></div>)}
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
