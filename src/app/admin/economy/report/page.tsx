"use client";

import { ReportLogos } from "@/components/ReportLogos";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { bothCalendars, fill, hijriMonthYear, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import type { DayStats, PointsReality } from "@/server/points-reality";
import s from "../economy.module.css";
import { LIST } from "../shared";

/** «واقع النقاط»: ما يجمعه الطلاب فعلاً. للإدارة، قراءةٌ فقط. */
export default function PointsRealityPage() {
  const { me } = useMe();
  const t = useT("economy");
  const locale = useLocale();
  const { data, state, retry } = useLoad<PointsReality>("/api/admin/economy/report");
  const n = (x: number) => num(x, locale);

  const facts = (d: DayStats): [string, string][] => [
    ["realAverage", n(d.average)], ["realMedian", n(d.median)], ["realBest", n(d.best)],
    ["realReached", n(d.reachedStudents)], ["realTimes", n(d.reachedTimes)], ["realDays", n(d.days)],
  ];
  const all = data && facts(data.all), recent = data && facts(data.recent);

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={LIST} title={t("realTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbPoints"), href: LIST }, { label: t("realTitle") }]}>
      {!data && (state === "failed" ? <p className={m.error} role="alert">{t("realFailed")} <button type="button" className={m.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={320} />)}
      {data && all && recent && (
        <div className={s.report}>
          <ReportLogos />
          <section data-testid="real-days">
            <h2 className={s.group}>{t("realDay")}</h2>
            <div className={m.wrap}><table className={m.table}>
              <thead><tr><th scope="col" /><th scope="col">{t("realRecent")}</th><th scope="col">{t("realAll")}</th></tr></thead>
              <tbody>{all.map(([k, v], i) => <tr key={k}><th scope="row" className={s.cellName}>{fill(t(k), { n: n(data.target) })}</th><td><b>{recent[i]![1]}</b></td><td>{v}</td></tr>)}</tbody>
            </table></div>
            <p className={s.note}>{t("realDayNote")}</p>
          </section>

          <section data-testid="real-top">
            <h2 className={s.group}>{t("realTop")}</h2>
            {data.top.length === 0 ? <p className={m.empty}>{t("realNone")}</p> : (
              <div className={m.wrap}><table className={m.table}>
                <thead><tr><th scope="col">{t("realStudent")}</th><th scope="col">{t("realSince")}</th><th scope="col">{t("realBalance")}</th></tr></thead>
                <tbody>{data.top.map((x, i) => <tr key={i}><td className={s.cellName}>{x.name}</td><td>{x.since ? bothCalendars(x.since, locale) : "—"}</td><td><b>{n(x.balance)}</b></td></tr>)}</tbody>
              </table></div>
            )}
          </section>

          <section data-testid="real-months">
            <h2 className={s.group}>{t("realMonths")}</h2>
            {data.months.length === 0 ? <p className={m.empty}>{t("realNone")}</p> : (
              <div className={m.wrap}><table className={m.table}>
                <thead><tr><th scope="col">{t("realMonth")}</th><th scope="col">{t("realGranted")}</th><th scope="col">{t("realLeft")}</th></tr></thead>
                <tbody>{data.months.map((x) => <tr key={x.from}><td className={s.cellName}>{hijriMonthYear(x.from, locale)}</td><td><b>{n(x.granted)}</b></td><td>{n(x.left)}</td></tr>)}</tbody>
              </table></div>
            )}
            <p className={s.note}>{t("realMonthsNote")}</p>
          </section>

          <section data-testid="real-items">
            <h2 className={s.group}>{t("realItems")}</h2>
            <div className={m.wrap}><table className={m.table}>
              <thead><tr><th scope="col">{t("colName")}</th><th scope="col">{t("colValue")}</th><th scope="col">{t("realGrantedTimes")}</th></tr></thead>
              <tbody>{data.items.map((x, i) => <tr key={i} className={x.active ? undefined : m.off}><td className={s.cellName}>{x.name}</td><td><bdi dir="ltr">{x.value > 0 ? "+" : x.value < 0 ? "−" : ""}{n(Math.abs(x.value))}</bdi></td><td><b>{n(x.times)}</b></td></tr>)}</tbody>
            </table></div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
