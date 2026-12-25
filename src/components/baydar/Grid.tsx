"use client";

import Link from "next/link";
import { useState } from "react";

import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import s from "./baydar.module.css";
import type { Fruit } from "./client";
import { FruitPicture } from "./Fruit";

/** الثمار ببطاقاتها. `balance` يُظهر ما بقي لكلٍّ منها، و`href` يفتح صفحتها. */
export function FruitGrid({ items, balance, href, empty }: { items: Fruit[]; balance?: number | null; href?: (id: string) => string; empty: string }) {
  const t = useT("market"), locale = useLocale();
  const [cat, setCat] = useState("");
  const cats = [...new Map(items.flatMap((i) => (i.categoryId && i.category ? [[i.categoryId, i.category] as const] : []))).entries()];
  const shown = items.filter((i) => !cat || i.categoryId === cat);
  if (!items.length) return <p className={m.empty}>{empty}</p>;
  const body = (i: Fruit) => <>
    <FruitPicture item={i} />
    <b>{i.nameAr}</b>
    {i.descriptionAr && <span className={s.sub}>{i.descriptionAr}</span>}
    <span className={s.foot}>
      <span className={s.between}><span className={s.points}>{num(i.pricePoints, locale)} {t("storePoints")}</span>{i.stock !== null && <span className={s.sub}>{fill(t("leftN"), { n: num(i.stock, locale) })}</span>}</span>
      {balance != null && <>
        <span className={s.bar}><i className={balance >= i.pricePoints ? s.full : ""} style={{ width: `${Math.max(0, Math.min(100, (balance / i.pricePoints) * 100))}%` }} /></span>
        {balance >= i.pricePoints ? <span className={s.good}>{t("studentBidderAfford")}</span> : <span className={s.sub}>{fill(t("needN"), { n: num(i.pricePoints - balance, locale) })}</span>}
      </>}
    </span>
  </>;
  return <>
    {cats.length > 1 && (
      <div className={m.chips} style={{ margin: 0 }}>
        {[["", t("storeCatAll")] as const, ...cats].map(([id, name]) => <button key={id} type="button" className={`${m.chip} ${s.tap}`} aria-pressed={cat === id} onClick={() => setCat(id)}>{name}</button>)}
      </div>
    )}
    <ul className={s.grid} data-testid="fruits">{shown.map((i) => <li key={i.id}>{href ? <Link className={s.card} href={href(i.id)}>{body(i)}</Link> : <div className={s.card}>{body(i)}</div>}</li>)}</ul>
  </>;
}
