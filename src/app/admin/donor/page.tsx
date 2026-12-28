"use client";

import { useCallback, useState, type CSSProperties } from "react";

import { DonorTabs } from "@/components/donor/DonorTabs";
import { Hadith, Paper, Tiles } from "@/components/donor/Paper";
import s from "@/components/donor/paper.module.css";
import { ShareSection, type Draw } from "@/components/donor/ShareSection";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { counted } from "@/i18n/plural";
import { useLocale, useT } from "@/i18n/useT";
import { PERIODS, READINGS, type DonorImpact, type Harvest, type Impact, type Period, type Reading } from "@/lib/donor-impact";
import { hijriParts } from "@/lib/hijri-month";
import type { Locale } from "@/lib/locale";
import { drawHarvestPoster, drawImpactPoster } from "@/lib/poster-draw";
import { roundJuz } from "@/lib/program-reports";
import { fill, hijriDayMonth, hijriMonthYear, num, percent } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

const COLOR: Record<Reading, string> = { hifz: "var(--p-green)", tarseekh: "var(--p-amber)", review: "var(--p-violet)", sard: "var(--p-red)" };

/** «رجب 1448» · «من محرّم إلى رجب 1448» · «من 8 رجب إلى 14 رجب 1448». */
function spanOf(period: Period, { from, to }: Impact, locale: Locale, text: string): string {
  const year = (iso: string) => hijriParts(iso).year, end = hijriMonthYear(to, locale), start = hijriMonthYear(from, locale);
  if (period === "week") return fill(text, { a: hijriDayMonth(from, locale), b: `${hijriDayMonth(to, locale)} ${year(to)}` });
  return start === end ? end : fill(text, { a: year(from) === year(to) ? start.replace(/ \d+$/, "") : start, b: end });
}

/** «أثر عطائك»: ما تُلي من القرآن في المدّة، ثمّ آخر برنامج حصاد. أرقامٌ مجموعة بلا أسماء. */
export default function DonorPage() {
  const t = useT("impact");
  const { me } = useMe();
  const { data, state, retry } = useLoad<DonorImpact>("/api/donor/impact");
  const [period, setPeriod] = useState<Period>("month");
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/donor" title={t("title")} noHero>
      <div className={s.sheet}>
        <Paper title={t("title")} sub={t("sub")}>
          <div className={s.pills} role="group" aria-label={t("periods")}>
            {PERIODS.map((p) => <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>{t(p)}</button>)}
          </div>
          {!data && (state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={420} />)}
          {data && <PeriodSection key={period} period={period} impact={data.periods[period]} />}
          {data?.harvest && <HarvestSection h={data.harvest} />}
          <Hadith text={t("hadithLetter")} by={t("hadithLetterBy")} />
        </Paper>
        <DonorTabs />
      </div>
    </AppShell>
  );
}

function PeriodSection({ period, impact }: { period: Period; impact: Impact }) {
  const t = useT("impact"), locale = useLocale(), n = (x: number) => num(x, locale);
  const title = t(`title_${period}`), sub = spanOf(period, impact, locale, t("span"));
  const draw = useCallback<Draw>((canvas, live) => drawImpactPoster(canvas, impact, title, sub, locale, live), [impact, title, sub, locale]);
  const { pages, ayahs, letters, parts, people, attendance, khatm } = impact, most = Math.max(1, ...READINGS.map((k) => parts[k] ?? 0));
  const tail: ([string, string] | null)[] = [
    people === null ? null : [n(people), counted(people, "personLabel", locale)], attendance === null ? null : [percent(attendance, locale), t("attendance")], khatm === null ? null : [n(khatm), counted(khatm, "khatmLabel", locale)],
  ];
  if (pages === null) return <section><div className={s.title}><div><h3>{title}</h3><p>{sub}</p></div></div><p className={c.empty}>{t("empty")}</p><Tiles items={tail} /></section>;
  return (
    <section className={c.form} data-testid="impact">
      <ShareSection title={title} sub={sub} file={`albarrak-impact-${period}-${impact.to}.png`} draw={draw} />
      <div className={s.big}><b>{n(pages)}</b><span>{counted(pages, "pageRead", locale)}</span></div>
      <Tiles items={[[n(ayahs!), counted(ayahs!, "ayahLabel", locale)], [n(letters!), counted(letters!, "letterLabel", locale)]]} />
      <div className={s.card}>
        <h4>{t("where")}</h4>
        {READINGS.map((k) => parts[k] !== null && <div key={k} className={s.bar}><span>{t(k)}</span><i style={{ "--w": `${(parts[k]! / most) * 100}%`, "--c": COLOR[k] } as CSSProperties} /><b>{n(parts[k]!)}</b></div>)}
      </div>
      <Tiles items={tail} />
    </section>
  );
}

function HarvestSection({ h }: { h: Harvest }) {
  const t = useT("impact"), tr = useT("reports"), locale = useLocale(), n = (x: number) => num(x, locale);
  const date = `${hijriDayMonth(h.date, locale)}${locale === "en" ? "," : ""} ${hijriParts(h.date).year}`, each = roundJuz(h.juz / h.attended);
  const draw = useCallback<Draw>((canvas, live) => drawHarvestPoster(canvas, h, null, tr, locale, live), [h, tr, locale]);
  return (
    <section className={c.form} data-testid="harvest">
      <ShareSection title={t("harvest")} sub={h.makeup ? date : fill(t("harvestSub"), { date })} file={`albarrak-harvest-${h.date}.png`} draw={draw} />
      <div className={s.big}><b>{n(h.juz)}</b><span>{counted(h.juz, "juzHeard", locale)} {t("harvestLine")}</span></div>
      <Tiles items={[[n(h.attended), counted(h.attended, "hafizLabel", locale)], h.listeners === null ? null : [n(h.listeners), counted(h.listeners, "listenerLabel", locale)], [n(h.faces), counted(h.faces, "pageLabel", locale)]]} />
      <Tiles items={[h.excellent === null ? null : [n(h.excellent), tr("excellent")], h.pass === null ? null : [n(h.pass), tr("pass")], [n(each), counted(each, "juzEach", locale)]]} />
    </section>
  );
}
