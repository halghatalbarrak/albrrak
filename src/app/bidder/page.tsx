"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import s from "@/components/baydar/baydar.module.css";
import { call, type Fruit } from "@/components/baydar/client";
import { FruitPicture } from "@/components/baydar/Fruit";
import { FruitGrid } from "@/components/baydar/Grid";
import { StudentBaydar } from "@/components/baydar/StudentBaydar";
import { STATUS, Suggestions } from "@/components/baydar/Suggestions";
import { DonorTabs } from "@/components/donor/DonorTabs";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { hasStudentPage } from "@/lib/home-for";
import { num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import type { GuardianGift } from "@/server/market";

/**
 * «البيدر» لكلّ من يدخل: الطالب بيدره ورصيده، ووليّ الأمر بيدر أبنائه وهداياه، ومن سواهما الثمار للمشاهدة.
 * من له أكثر من صفةٍ يتنقّل بينها.
 */
export default function BidderPage() {
  const t = useT("market");
  const { me } = useMe();
  const [children, setChildren] = useState<{ studentId: string; name: string }[] | null>(null);
  const [tab, setTab] = useState<"mine" | "children" | "all" | null>(null);
  useEffect(() => { void call<{ students?: { studentId: string; name: string }[] }>("/api/me/guarded").then((r) => setChildren(r.data?.students ?? [])); }, []);

  const ready = me && children;
  const tabs = ready ? ([...(hasStudentPage(me) ? ["mine" as const] : []), ...(children.length ? ["children" as const] : []), ...(hasStudentPage(me) ? [] : ["all" as const])]) : [];
  const now = tab && tabs.includes(tab) ? tab : tabs[0];
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/bidder" title={t("crumbBaydar")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbBaydar") }]}>
      {!ready ? <Skeleton height={320} /> : (
        <div className={s.page}>
          {tabs.length > 1 && <div className={m.chips} style={{ margin: 0 }}>{tabs.map((x) => <button key={x} type="button" aria-pressed={x === now} className={`${m.chip} ${s.tap}`} onClick={() => setTab(x)}>{t(`tab_${x}`)}</button>)}</div>}
          {now === "mine" && <StudentBaydar />}
          {now === "children" && <ChildrenBaydar kids={children} canGift={me.roles.includes("GUARDIAN")} />}
          {now === "all" && <OpenBaydar />}
          {me.roles.includes("DONOR") && <DonorTabs alone />}
        </div>
      )}
    </AppShell>
  );
}

function useFruits(url: string) {
  const [data, setData] = useState<{ items: Fruit[]; balance?: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null); setFailed(false);
    void call<{ items: Fruit[]; balance?: number }>(url).then((r) => { if (live) { setData(r.data); setFailed(!r.data); } });
    return () => { live = false; };
  }, [url]);
  return { data, failed };
}

function OpenBaydar() {
  const t = useT("market");
  const { data, failed } = useFruits("/api/market/bidder");
  if (failed) return <p role="alert" className={m.error}>{t("storeLoadError")}</p>;
  return <section className={s.page} data-testid="open-baydar"><p className={s.sub}>{t("viewOnly")}</p>{data ? <FruitGrid items={data.items} empty={t("storeEmpty")} /> : <Skeleton height={260} />}</section>;
}

function ChildrenBaydar({ kids, canGift }: { kids: { studentId: string; name: string }[]; canGift: boolean }) {
  const t = useT("market"), locale = useLocale(), { hijri } = useFormat();
  const [id, setId] = useState(kids[0].studentId);
  const { data, failed } = useFruits(`/api/market/bidder?studentId=${encodeURIComponent(id)}`);
  const [gifts, setGifts] = useState<GuardianGift[]>([]);
  const load = useCallback(async () => { if (canGift) setGifts((await call<{ gifts?: GuardianGift[] }>("/api/market/gifts")).data?.gifts ?? []); }, [canGift]);
  useEffect(() => { void load(); }, [load]);
  return (
    <section className={s.page} data-testid="children-baydar">
      {kids.length > 1 && <div className={m.chips} style={{ margin: 0 }}>{kids.map((k) => <button key={k.studentId} type="button" className={`${m.chip} ${s.tap}`} aria-pressed={k.studentId === id} onClick={() => setId(k.studentId)}>{k.name}</button>)}</div>}
      <div className={s.hero}>
        <div><small>{kids.find((k) => k.studentId === id)?.name}</small><b>{num(data?.balance ?? 0, locale)}</b> {t("storePoints")}</div>
        <div className={s.acts}>
          <Link className={m.btn} href="/guardian/market-requests">{t("guardianRequestsTitle")}</Link>
          {canGift && <Link className={m.btn} data-testid="new-gift" href={`/bidder/new?studentId=${encodeURIComponent(id)}`}>{t("giftNew")}</Link>}
        </div>
      </div>
      {gifts.length > 0 && <>
        <h2>{t("giftsMine")}</h2>
        <ul className={s.list} data-testid="my-gifts">
          {gifts.map((g) => (
            <li key={g.id}>
              <div className={s.row}>
                <FruitPicture item={g} small />
                <span className={s.grow}><b>{g.nameAr}</b><span className={s.sub}>{t("giftFor")}: {g.only ?? t("giftAll")} · {hijri(String(g.createdAt).slice(0, 10))}</span></span>
                <span className={`${m.badge} ${STATUS[g.status].tone}`}>{t(STATUS[g.status].key)}</span>
              </div>
              {g.status === "REJECTED" && g.reason && <p className={s.reason}>{t("reason")}: {g.reason}</p>}
            </li>
          ))}
        </ul>
      </>}
      {failed ? <p role="alert" className={m.error}>{t("storeLoadError")}</p> : data ? <FruitGrid items={data.items} balance={data.balance ?? 0} empty={t("bidderNoItems")} /> : <Skeleton height={260} />}
      <Suggestions key={id} studentId={id} />
    </section>
  );
}
