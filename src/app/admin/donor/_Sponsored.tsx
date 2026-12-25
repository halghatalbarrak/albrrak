"use client";

import { Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import k from "@/components/khatm.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { spanText } from "@/i18n/span";
import { trendText } from "@/lib/khatm-text";
import { fill, num, percent } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import type { SponsoredCircle } from "@/server/donor-khatm";

/** ختمات طلاب حلقات المانح: بلا أسماء، والمدّة تقريبيّة. */
export function SponsoredKhatm() {
  const t = useT("khatm");
  const locale = useLocale();
  const { data, state } = useLoad<{ circles: SponsoredCircle[] }>("/api/donor/khatm");
  return (
    <section data-testid="sponsored-khatm" style={{ marginBottom: 24 }}>
      <h2 style={{ fontSize: 18, fontWeight: 600 }}>{t("sponsored")}</h2>
      {!data ? (state === "failed" ? <p className={c.error}>{t("failed")}</p> : <Skeleton height={80} />)
        : data.circles.length === 0 ? <p className={c.empty}>{t("sponsoredNone")}</p>
          : data.circles.map((x, i) => (
            <div key={i} className={k.card}>
              <b>{x.circleName}</b>
              {x.students.map((s, j) => (
                <span key={j} className={k.line} data-testid="sponsored-student">
                  <span>{fill(t("sponsoredStudent"), { n: num(j + 1, locale) })}</span>
                  {s.donePct !== null && <span>{fill(t("done"), { pct: percent(s.donePct, locale) })}</span>}
                  {s.kind === "ABOUT" ? (
                    <>
                      <span>{fill(t("remaining"), { span: fill(t("about"), { span: spanText(s.left, locale, locale === "ar" ? "OBL" : "NOM") }) })}</span>
                      <span className={k[s.trend.kind]}>{trendText("span" in s.trend ? { ...s.trend, days: 0 } : s.trend, t, locale)}</span>
                    </>
                  ) : <span className={s.kind === "COMPLETE" ? k.COMPLETE : undefined}>{s.kind === "COMPLETE" ? t("COMPLETE") : fill(t("unknown"), { why: t(s.kind) })}</span>}
                </span>
              ))}
            </div>
          ))}
    </section>
  );
}
