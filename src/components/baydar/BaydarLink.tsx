"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import type { MySuggestion } from "@/server/gift-suggestions";
import s from "./baydar.module.css";
import { call } from "./client";

/** زرّ «البيدر» في صفحة الطالب: رصيده، وتنبيهٌ إن جاء ردٌّ على اقتراحه. */
export function BaydarLink() {
  const t = useT("market"), locale = useLocale();
  const [balance, setBalance] = useState<number | null>(null);
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    void call<{ balance?: number }>("/api/market/bidder").then((r) => setBalance(r.data?.balance ?? null));
    void call<{ suggestions?: MySuggestion[] }>("/api/market/suggestions").then((r) => setFresh(r.data?.suggestions?.filter((x) => x.fresh).length ?? 0));
  }, []);
  return (
    <Link href="/bidder" className={`${s.link} ${fresh ? s.alert : ""}`} data-testid="baydar-link">
      <span>{t("crumbBaydar")}{fresh > 0 && <span className={s.good}> · {t("sugAnswered")}</span>}</span>
      {balance !== null && <span className={s.points}>{fill(t("nPoints"), { n: num(balance, locale) })}</span>}
    </Link>
  );
}
