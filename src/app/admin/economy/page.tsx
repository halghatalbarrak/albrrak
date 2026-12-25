"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { PointsValues } from "@/components/points/PointsValues";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import s from "./economy.module.css";
import { EVENT_KEY, LIST, PERIOD_KEY, SOURCE_KEY, type Item } from "./shared";

const TABS = ["tabAll", "tabEarn", "tabDeduct"] as const;
const inTab = (tab: (typeof TABS)[number]) => (i: Item) => tab === "tabAll" || (i.value >= 0) === (tab === "tabEarn");

/** «بنود النقاط»: كلّ بندٍ في سطرٍ بمفتاح تفعيله، والضغط عليه يفتح تفاصيله. */
export default function AdminEconomyPage() {
  const { me } = useMe();
  const t = useT("economy");
  const locale = useLocale();
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("tabAll");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    const res = await apiFetch("/api/admin/economy").catch(() => null);
    if (res?.status === 401) { window.location.href = "/login"; return; }
    if (!res?.ok) { setErr(res?.status === 403 ? "errNoPermission" : "errFetchItems"); return; }
    setItems(((await res.json()) as { items?: Item[] }).items ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = async (path: string, init: { method: string; body?: object }): Promise<boolean> => {
    setBusy(true); setErr(null);
    const res = await apiFetch(path, init).catch(() => null);
    const j = res?.ok ? null : ((await res?.json().catch(() => null)) as { error?: string } | null | undefined);
    setBusy(false);
    if (res?.ok) { await load(); return true; }
    setErr(j?.error ?? "errToggle");
    return false;
  };
  const toggle = (i: Item) => void send("/api/admin/economy", { method: "PATCH", body: { id: i.id, active: !i.active } });
  const del = async (i: Item) => {
    if (!window.confirm(fill(t("confirmDelete"), { name: i.nameAr }))) return;
    await send(`/api/admin/economy?id=${encodeURIComponent(i.id)}`, { method: "DELETE" });
    setOpenId(null);
  };

  const source = (i: Item) => t(SOURCE_KEY[i.grantSource]) + (i.grantSource === "AUTO" && i.eventType ? ` — ${t(EVENT_KEY[i.eventType])}` : "");
  const limit = (i: Item) => (i.limitPeriod === "NONE" ? t("noLimit") : `${num(i.limitCount ?? 0, locale)} / ${t(PERIOD_KEY[i.limitPeriod])}`);
  const value = (i: Item) => `${i.value >= 0 ? "+" : "−"}${num(Math.abs(i.value), locale)}`;
  const errText = err && <p role="alert" className={m.error}>{t(err)}</p>;

  const row = (i: Item) => (
    <li key={i.id} className={`${s.row} ${i.active ? "" : s.off}`} data-testid="point-item">
      <button type="button" className={s.open} aria-haspopup="dialog" onClick={() => setOpenId(i.id)}>
        <span className={`${s.value} ${i.value >= 0 ? s.plus : s.minus}`}>{value(i)}</span>
        <span className={s.text}><b>{i.nameAr}</b><small>{source(i)} · {limit(i)}</small></span>
      </button>
      <button type="button" role="switch" aria-checked={i.active} aria-label={fill(t("toggleItem"), { name: i.nameAr })} className={s.switch} disabled={busy} onClick={() => toggle(i)} />
    </li>
  );
  const open = items?.find((i) => i.id === openId) ?? null;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={LIST}
      title={t("listTitle")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("crumbPoints") }]}>
      {!open && errText}
      {!items && (err ? <button type="button" className={m.btn} onClick={() => void load()}>{t("retry")}</button> : <Skeleton height={320} />)}
      {items && (
        <>
          <div className={s.top}>
            <div className={s.tabs} role="tablist">
              {TABS.map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(k)} <b>{num(items.filter(inTab(k)).length, locale)}</b></button>
              ))}
            </div>
            <div className={s.actions}>
              <Link className={m.btn} data-testid="open-reality" href={`${LIST}/report`}>{t("realTitle")}</Link>
              <Link className={m.btnPrimary} href={`${LIST}/new`}>{t("newItem")}</Link>
            </div>
          </div>
          {items.length === 0 && <p className={m.empty}>{t("listEmpty")}</p>}
          {(["tabEarn", "tabDeduct"] as const).filter((g) => tab === "tabAll" || tab === g).map((g) => {
            const rows = items.filter(inTab(g));
            return rows.length > 0 && <section key={g} data-testid={g}><h2 className={s.group}>{t(g)}</h2><ul className={s.list}>{rows.map(row)}</ul></section>;
          })}
          {items.length > 0 && <p className={s.hint}>{t("hint")}</p>}
          <div style={{ marginTop: 16 }}><PointsValues /></div>
        </>
      )}
      <Modal open={!!open} onClose={() => { setOpenId(null); setErr(null); }} title={open?.nameAr ?? ""} footer={open && <>
        <Link className={m.btnPrimary} style={{ minHeight: 44 }} href={`${LIST}/${open.id}/edit`}>{t("edit")}</Link>
        <button type="button" className={m.btnDanger} style={{ minHeight: 44 }} disabled={busy} onClick={() => void del(open)}>{t("delete")}</button>
      </>}>
        {open && <>
          {errText}
          <dl className={s.facts}>
            <dt>{t("fieldName")}</dt><dd>{open.nameAr}</dd>
            <dt>{t("colValue")}</dt><dd><bdi dir="ltr">{value(open)}</bdi></dd>
            <dt>{t("fieldSource")}</dt><dd>{t(SOURCE_KEY[open.grantSource])}</dd>
            {open.grantSource === "AUTO" && open.eventType && <><dt>{t("fieldEvent")}</dt><dd>{t(EVENT_KEY[open.eventType])}</dd></>}
            <dt>{t("fieldPeriod")}</dt><dd>{t(PERIOD_KEY[open.limitPeriod])}</dd>
            {open.limitPeriod !== "NONE" && <><dt>{t("fieldLimitCount")}</dt><dd>{num(open.limitCount ?? 0, locale)}</dd></>}
            <dt>{t("colState")}</dt><dd>{t(open.active ? "stateActive" : "stateInactive")}</dd>
          </dl>
        </>}
      </Modal>
    </AppShell>
  );
}
