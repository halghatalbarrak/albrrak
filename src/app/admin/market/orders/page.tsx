"use client";

import type { Locale } from "@/lib/locale";
import { INTL } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Badge, Button, Table, ui, sp, type Column } from "@/components/ui";
import { useT, useLocale } from "@/i18n/useT";
import { arNum } from "@/lib/format";
import { LIST } from "../shared";

interface Order {
  id: string;
  studentName: string;
  itemName: string;
  imageUrl: string | null;
  pricePaid: number;
  createdAt: string;
  deliveredAt: string | null;
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

function fmtDate(iso: string, locale: Locale) {
  return new Date(iso).toLocaleString(INTL[locale], {
    timeZone: "Asia/Riyadh", day: "numeric", month: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export default function AdminMarketOrdersPage() {
  const locale = useLocale();
  const t = useT("market");
  const { me } = useMe();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [delivering, setDelivering] = useState<string | null>(null);
  const [deliverErr, setDeliverErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t_ = await tok();
    if (!t_) return;
    const res = await fetch("/api/admin/market/orders", { headers: { authorization: `Bearer ${t_}` } });
    if (!res.ok) { setErr(t("adminOrdersLoadError")); return; }
    const data = (await res.json()) as { orders: Order[] };
    setOrders(data.orders);
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  async function deliver(id: string) {
    const t_ = await tok();
    if (!t_) return;
    setDelivering(id); setDeliverErr(null);
    const res = await fetch("/api/admin/market/orders", {
      method: "PATCH", headers: { "content-type": "application/json", authorization: `Bearer ${t_}` },
      body: JSON.stringify({ id }),
    });
    if (res.ok) void load();
    else setDeliverErr(t("adminOrdersDeliverErr"));
    setDelivering(null);
  }

  const cols: Column<Order>[] = [
    { key: "student", header: t("adminOrdersColStudent"), cell: (o) => o.studentName },
    { key: "item", header: t("adminOrdersColItem"), cell: (o) => (
      <span style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {o.imageUrl && <img src={o.imageUrl} alt="" width={28} height={28} style={{ borderRadius: ui.radius.sm, objectFit: "cover" }} />}
        {o.itemName}
      </span>
    ) },
    { key: "price", header: t("adminOrdersColPaid"), cell: (o) => <>{arNum(o.pricePaid)} {t("storePoints")}</> },
    { key: "date", header: t("adminOrdersColDate"), cell: (o) => fmtDate(o.createdAt, locale) },
    { key: "status", header: t("adminOrdersColStatus"), cell: (o) => o.deliveredAt
      ? <Badge tone="success">{t("adminOrdersDelivered")}</Badge>
      : <Badge tone="neutral">{t("adminOrdersPending")}</Badge>
    },
    { key: "act", header: t("adminOrdersColAction"), cell: (o) => !o.deliveredAt ? (
      <Button size="sm" disabled={delivering === o.id} onClick={() => void deliver(o.id)}>
        {delivering === o.id ? t("adminOrdersDelivering") : t("adminOrdersDeliver")}
      </Button>
    ) : null },
  ];

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/market"
      title={t("adminOrdersPageTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("crumbBaydar"), href: LIST }, { label: t("adminOrdersPageTitle") }]}>

      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      {deliverErr && <p style={{ color: ui.color.danger }}>{deliverErr}</p>}
      {!orders && !err && <p style={{ color: ui.color.muted }}>{t("loading")}</p>}
      {orders && <Table columns={cols} rows={orders} empty={t("adminOrdersEmpty")} />}
    </AppShell>
  );
}
