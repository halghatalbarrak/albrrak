"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import s from "@/components/baydar/baydar.module.css";
import { call } from "@/components/baydar/client";
import { FruitPicture } from "@/components/baydar/Fruit";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import eco from "@/app/admin/economy/economy.module.css";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import type { MarketPricing } from "@/lib/market-price";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import type { AdminSuggestion } from "@/server/gift-suggestions";
import type { AdminMarketItem, PendingGift } from "@/server/market";
import type { MarketBudget } from "@/server/market-settings";
import { FruitAd } from "./ad";
import { DecideGift, DecideSuggestion } from "./decide";

const SCOPE = { ALL: "scopeAll", CIRCLES: "scopeCircles", MUDDAKIR: "scopeMuddakir" } as const;

/** إدارة البيدر: الميزانية، وما ينتظر القرار، والثمار كلّها بأسعارها وكمياتها. */
export default function AdminMarketPage() {
  const t = useT("market"), locale = useLocale(), { hijri } = useFormat();
  const { me } = useMe();
  const [items, setItems] = useState<AdminMarketItem[] | null>(null);
  const [gifts, setGifts] = useState<PendingGift[]>([]);
  const [sug, setSug] = useState<{ pending: AdminSuggestion[]; decided: AdminSuggestion[] } | null>(null);
  const [money, setMoney] = useState<{ pricing: MarketPricing; budget: MarketBudget; adText: string } | null>(null);
  const [ad, setAd] = useState<AdminMarketItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState<{ gift: PendingGift } | { suggestion: AdminSuggestion } | null>(null);
  const n = (x: number) => num(x, locale);

  const load = useCallback(async () => {
    const [i, g, x, b] = await Promise.all([
      call<{ items: AdminMarketItem[] }>("/api/admin/market"),
      call<{ gifts: PendingGift[] }>("/api/admin/market/gifts"),
      call<{ pending: AdminSuggestion[]; decided: AdminSuggestion[] }>("/api/admin/market/suggestions"),
      call<{ pricing: MarketPricing; budget: MarketBudget; adText: string }>("/api/admin/market/settings"),
    ]);
    if (!i.data) { setError(i.error ?? t("errFetchItems")); return; }
    setItems(i.data.items); setGifts(g.data?.gifts ?? []); setSug(x.data); setMoney(b.data);
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  const act = async (init: { url?: string; method: string; body?: object }) => {
    setBusy(true); setError(null);
    const r = await call(init.url ?? "/api/admin/market", { method: init.method, body: init.body });
    setBusy(false);
    if (r.data) await load(); else setError(r.error ?? t("errDoAction"));
  };
  const budget = money?.budget;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/market"
      title={t("adminTitle")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("crumbBaydar") }]}>
      {error && <p role="alert" className={m.error}>{error}</p>}
      {!items ? !error && <Skeleton height={320} /> : (
        <div className={s.page}>
          <div className={s.acts}>
            <Link className={m.btnPrimary} href="/admin/market/new">{t("newFruit")}</Link>
            <Link className={m.btn} href="/admin/market/orders">{t("adminOrdersLinkFromAdmin")}</Link>
            <Link className={m.btn} href="/admin/market/categories">{t("catsLinkFromAdmin")}</Link>
            <Link className={m.btn} data-testid="market-settings" href="/admin/market/settings">{t("setTitle")}</Link>
          </div>

          {budget && budget.items > 0 && (
            <section className={s.box} data-testid="budget">
              <div className={s.between}><h2>{t("budgetTitle")}</h2><span className={s.sub}>{t("budgetHint")}</span></div>
              {budget.items === budget.unpriced ? <p className={s.sub}>{t("budgetNone")}</p> : <>
                <p><span className={s.big}>{n(budget.cost)}</span> {fill(t("budgetOf"), { n: n(budget.budget) })}</p>
                <span className={s.bar}><i className={budget.cost > budget.budget ? s.over : s.full} style={{ width: `${budget.budget ? Math.min(100, (budget.cost / budget.budget) * 100) : 100}%` }} /></span>
                <p className={budget.cost > budget.budget ? s.unset : s.sub} style={{ whiteSpace: "normal" }}>{fill(t(budget.cost > budget.budget ? "budgetOver" : "budgetLeft"), { n: n(Math.round(Math.abs(budget.budget - budget.cost) * 100) / 100) })}</p>
                {budget.unpriced > 0 && <p className={s.sub}>{fill(t("budgetUnpriced"), { n: n(budget.unpriced) })}</p>}
                {budget.unlimited > 0 && <p className={s.sub}>{fill(t("budgetUnlimited"), { n: n(budget.unlimited) })}</p>}
              </>}
            </section>
          )}

          {gifts.length > 0 && (
            <section className={s.page} data-testid="pending-gifts">
              <h2>{t("giftsWaiting")} {n(gifts.length)}</h2>
              <ul className={s.list}>
                {gifts.map((g) => (
                  <li key={g.id}><div className={s.row}>
                    <FruitPicture item={g} small />
                    <span className={s.grow}><b>{g.nameAr}</b><span className={s.sub}>{t("giftFor")}: {g.only ?? t("giftAll")} · {t("giftBy")}: {g.proposedByName ?? "—"} · {hijri(String(g.createdAt).slice(0, 10))}</span></span>
                    <button type="button" className={`${m.btnPrimary} ${s.tap}`} onClick={() => setDeciding({ gift: g })}>{t("decide")}</button>
                  </div></li>
                ))}
              </ul>
            </section>
          )}

          {sug && sug.pending.length > 0 && (
            <section className={s.page} data-testid="pending-suggestions">
              <h2>{t("sugWaiting")} {n(sug.pending.length)}</h2>
              <ul className={s.list}>
                {sug.pending.map((x) => (
                  <li key={x.id}><div className={s.row}>
                    <FruitPicture item={{ nameAr: x.nameAr, imageUrl: null }} small />
                    <span className={s.grow}><b>{x.nameAr}</b><span className={s.sub}>{x.studentName} · {t(x.hafiz ? "scopeMuddakir" : "scopeCircles")} · {hijri(x.createdAt.slice(0, 10))}</span>{x.reason && <span className={s.sub}>{x.reason}</span>}</span>
                    <button type="button" className={`${m.btnPrimary} ${s.tap}`} onClick={() => setDeciding({ suggestion: x })}>{t("decide")}</button>
                  </div></li>
                ))}
              </ul>
            </section>
          )}

          <h2>{t("fruits")} {n(items.length)}</h2>
          {items.length === 0 ? <p className={m.empty}>{t("fruitsEmpty")}</p> : (
            <ul className={s.grid} data-testid="admin-fruits">
              {items.map((i) => (
                <li key={i.id} data-testid="admin-fruit">
                  <div className={`${s.card} ${i.active ? "" : m.off}`}>
                    <FruitPicture item={i} />
                    <b>{i.nameAr}</b>
                    {i.descriptionAr && <span className={s.sub}>{i.descriptionAr}</span>}
                    <span className={s.foot}>
                      <span className={s.between}>
                        {i.pricePoints > 0 ? <span className={s.points}>{fill(t("nPoints"), { n: n(i.pricePoints) })}</span> : <Link className={`${s.unset} ${s.tap}`} href={`/admin/market/${i.id}/edit`}>{t("setPoints")}</Link>}
                        <span className={s.sub}>{i.stock === null ? t("noLimit") : fill(t("leftN"), { n: n(i.stock) })}</span>
                      </span>
                      <span className={s.sub}>{i.priceRiyal === null ? t("noRiyal") : fill(t("riyals"), { n: n(i.priceRiyal) })}</span>
                      <span className={s.tags}>
                        <span className={m.badge}>{i.only ?? t(SCOPE[i.scope])}</span>
                        {i.fromGuardian && <span className={m.badge}>{t("fromGuardian")}</span>}
                        {i.stock === 0 && <span className={`${m.badge} ${m.no}`}>{t("soldOut")}</span>}
                        {(!i.active || i.stock === 0 || i.pricePoints < 1) && <span className={`${m.badge} ${m.no}`}>{t("notShown")}</span>}
                      </span>
                      <span className={`${s.between} ${s.tools}`}>
                        <span className={s.sub}>{t("toStudents")}</span>
                        <button type="button" role="switch" aria-checked={i.active} aria-label={fill(t("showFruit"), { name: i.nameAr })} className={eco.switch} disabled={busy} onClick={() => void act({ method: "PATCH", body: { id: i.id, active: !i.active } })} />
                      </span>
                      <button type="button" className={m.btnPrimary} onClick={() => setAd(i)}>{t("adDownload")}</button>
                      <span className={s.acts}>
                        <Link className={m.btn} href={`/admin/market/${i.id}/edit`}>{t("actEdit")}</Link>
                        <button type="button" className={m.btn} disabled={busy} onClick={() => { if (window.confirm(fill(t("deleteQ"), { name: i.nameAr }))) void act({ url: `/api/admin/market?id=${encodeURIComponent(i.id)}`, method: "DELETE" }); }}>{t("actDelete")}</button>
                      </span>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {sug && sug.decided.length > 0 && (
            <details className={s.box}>
              <summary>{t("sugDecided")}</summary>
              <ul className={s.list}>
                {sug.decided.map((x) => (
                  <li key={x.id}><div className={s.between}><b>{x.nameAr}</b><span className={`${m.badge} ${x.status === "APPROVED" ? m.ok : m.no}`}>{t(x.status === "APPROVED" ? "stApproved" : "stRejected")}</span></div><span className={s.sub}>{x.studentName} · {x.decisionReason}</span></li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {ad && <FruitAd item={ad} text={money?.adText ?? ""} onSaved={(adText) => setMoney((x) => x && { ...x, adText })} onClose={() => setAd(null)} />}
      {deciding && money && ("gift" in deciding
        ? <DecideGift gift={deciding.gift} pricing={money.pricing} onClose={() => setDeciding(null)} onDone={load} />
        : <DecideSuggestion suggestion={deciding.suggestion} pricing={money.pricing} onClose={() => setDeciding(null)} onDone={load} />)}
    </AppShell>
  );
}
