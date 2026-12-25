"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { CodeSection } from "@/app/me/CodeSection";
import { Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { num } from "@/lib/ui-format";
import s from "./baydar.module.css";
import { call, type Fruit } from "./client";
import { FruitGrid } from "./Grid";
import { Suggestions } from "./Suggestions";

/** بيدر الطالب: رصيده، وثماره وما بقي لكلٍّ منها، وطلباته، واقتراحاته. `kid`: وضع الطالب، مشاهدةٌ واقتراح. */
export function StudentBaydar({ kid }: { kid?: boolean }) {
  const t = useT("market"), locale = useLocale();
  const [data, setData] = useState<{ items: Fruit[]; balance?: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void call<{ items: Fruit[]; balance?: number }>("/api/market/bidder").then((r) => { setData(r.data); setFailed(!r.data); }); }, []);

  if (failed) return <p role="alert" className={m.error}>{t("storeLoadError")}</p>;
  if (!data) return <Skeleton height={260} />;
  return (
    <div className={s.page} data-testid="student-baydar">
      <div className={s.hero}>
        <div><small>{t("storeBalance")}</small><b>{num(data.balance ?? 0, locale)}</b> {t("storePoints")}</div>
        {!kid && <div className={s.acts}><Link className={m.btn} href="/market/orders">{t("ordersTitle")}</Link></div>}
      </div>
      {!kid && <CodeSection hasOwnStudent />}
      <FruitGrid items={data.items} balance={data.balance ?? 0} href={kid ? undefined : (id) => `/market/${id}`} empty={t("storeEmpty")} />
      <Suggestions />
    </div>
  );
}
