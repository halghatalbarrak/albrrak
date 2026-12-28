"use client";

import Link from "next/link";

import { Paper, Tiles } from "@/components/donor/Paper";
import p from "@/components/donor/paper.module.css";
import { NeedsList } from "@/components/needs/NeedsList";
import { Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { counted } from "@/i18n/plural";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num, percent } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import type { FamilyChild } from "@/server/family";
import s from "./family.module.css";

/** الأبناء كلّهم في لوحةٍ واحدة، ثمّ سوق البيدر و«أضف هدية» واحتياجات الحلقات. */
export function FamilyBoard() {
  const t = useT("guardian"), ti = useT("impact"), tn = useT("needs"), td = useDataText(), locale = useLocale(), n = (x: number) => num(x, locale);
  const { data, state, retry } = useLoad<{ children: FamilyChild[] }>("/api/guardian/family");
  return (
    <div className={s.wrap} data-testid="family">
      <Paper title={t("familyTitle")} sub={t("familySub")}>
        {!data && (state === "failed" ? <p role="alert" className={c.error}>{t("errLoad")} <button type="button" className={c.btn} onClick={retry}>{t("familyRetry")}</button></p> : <Skeleton height={200} />)}
        {data?.children.map((x) => (
          <article key={x.studentId} className={s.child} data-testid="family-child">
            <h3>{x.name}</h3>
            {x.places.map((y) => (
              <div key={y.place} className={s.place}>
                <span>{td(y.place)}</span>
                {y.rank !== null && <b className={s.rank}>{fill(t("familyRank"), { n: n(y.rank) })}</b>}
              </div>
            ))}
            {x.points <= 0 && <p className={s.cheer}>{t("familyCheer")}</p>}
            <Tiles items={[[n(x.points), counted(x.points, "pointLabel", locale)], [n(x.faces), counted(x.faces, "faceThisMonth", locale)], x.attendance === null ? null : [percent(x.attendance, locale), ti("attendance")]]} />
          </article>
        ))}
        <div className={s.doors}>
          <Link href="/bidder" prefetch={false} className={s.market} data-testid="baydar-door"><b>{t("familyBaydar")}</b><span>{t("familyBaydarSub")}</span></Link>
          <Link href="/bidder/new" prefetch={false} className={s.gift}><b>{t("familyGift")}</b><span>{t("familyGiftSub")}</span></Link>
        </div>
        <div className={p.title}><h3>{tn("title")}</h3></div>
        <NeedsList />
      </Paper>
    </div>
  );
}
