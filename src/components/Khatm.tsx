"use client";

import type { KhatmResult } from "@/server/estimate-khatm";
import { useLocale, useT } from "@/i18n/useT";
import { khatmTrend } from "@/lib/hijri-span";
import { remainingText, trendText } from "@/lib/khatm-text";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, fullDate, percent } from "@/lib/ui-format";
import { useKhatm } from "@/lib/useKhatm";
import s from "./khatm.module.css";

type Khatm = KhatmResult | "failed" | undefined;
/** `khatm` لمن وصله مع بيانات صفحته، وإلّا `studentId` فيُجلب («me»: الطالب نفسه). */
type Props = { khatm: Khatm; studentId?: never } | { studentId: string; khatm?: never };

function useParts(k: KhatmResult) {
  const t = useT("khatm");
  const locale = useLocale();
  const done = k.donePct == null ? null : fill(t("done"), { pct: percent(k.donePct, locale) });
  if (k.kind === "COMPLETE") return { t, done, status: t("COMPLETE"), date: null };
  if (k.kind !== "DATE") return { t, done, status: fill(t("unknown"), { why: t(k.kind) }), date: null };
  const trend = khatmTrend(k.date, k.previousDate);
  return {
    t, done, status: null,
    date: {
      ...fullDate(k.date, locale), left: remainingText(k.date, makkahDayDate(new Date()), t, locale),
      trend: trend.kind, trendText: trendText(trend, t, locale),
      note: !k.holidaysThrough ? t("noHolidays") : k.date > k.holidaysThrough ? fill(t("holidaysThrough"), { date: fullDate(k.holidaysThrough, locale).hijri }) : null,
    },
  };
}

function CardOf({ khatm }: { khatm: KhatmResult }) {
  const { t, done, status, date } = useParts(khatm);
  return (
    <section className={s.card} data-testid="khatm-card" aria-label={t("title")}>
      <div className={s.head}><b>{t("title")}</b>{khatm.kind !== "COMPLETE" && done && <span data-testid="khatm-done">{done}</span>}</div>
      {date ? (
        <>
          <span data-testid="khatm-date"><span className={s.date}>{date.hijri}</span><span className={s.muted}>{date.gregorian}</span></span>
          <span className={s.left} data-testid="khatm-left">{date.left}</span>
          <span className={s[date.trend]} data-testid="khatm-trend">{date.trendText}</span>
        </>
      ) : <span className={khatm.kind === "COMPLETE" ? s.COMPLETE : s.muted} data-testid="khatm-date">{status}</span>}
      {khatm.donePct != null && <span className={s.bar} aria-hidden><i style={{ width: `${khatm.donePct}%` }} /></span>}
      {date?.note && <span className={s.note}>{date.note}</span>}
    </section>
  );
}

function LineOf({ khatm }: { khatm: KhatmResult }) {
  const { t, done, status, date } = useParts(khatm);
  return (
    <span className={s.line} data-testid="khatm-line">
      {date ? (
        <>
          <span>{t("short")}: {date.hijri} — {date.gregorian}</span>
          <span>{date.left}</span>
          <span className={s[date.trend]}>{date.trendText}</span>
          {done && <span>{done}</span>}
        </>
      ) : (
        <>
          <span className={khatm.kind === "COMPLETE" ? s.COMPLETE : undefined}>{khatm.kind === "COMPLETE" ? status : `${t("short")}: ${status}`}</span>
          {khatm.kind !== "COMPLETE" && done && <span>{done}</span>}
        </>
      )}
    </span>
  );
}

/** «بطاقة الختمة» أعلى كلّ شاشةٍ تخصّ طالباً: التاريخ، والباقي، والتقدّم أو التأخّر، والمنجز. */
export function KhatmCard({ khatm, studentId }: Props) {
  const fetched = useKhatm(studentId);
  const t = useT("khatm");
  const k = studentId ? fetched : khatm;
  if (!k) return studentId ? <section className={s.card} aria-busy="true"><div className={s.head}><b>{t("title")}</b></div><span className={s.muted}>…</span></section> : null;
  return k === "failed" ? <section className={s.card}><div className={s.head}><b>{t("title")}</b></div><span className={s.muted}>{t("failed")}</span></section> : <CardOf khatm={k} />;
}

/** البطاقة نفسها سطراً، لصفوف القوائم. */
export function KhatmLine({ khatm, studentId }: Props) {
  const fetched = useKhatm(studentId);
  const t = useT("khatm");
  const k = studentId ? fetched : khatm;
  if (!k) return <span className={s.line}>…</span>;
  return k === "failed" ? <span className={s.line}>{t("failed")}</span> : <LineOf khatm={k} />;
}
