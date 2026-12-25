"use client";

import { Arrow } from "@/components/ui/Arrow";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useT } from "@/i18n/useT";
import { AppShell, Button, ui } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";

interface Order {
  id: string;
  itemName: string;
  imageUrl: string | null;
  pricePaid: number;
  createdAt: string;
  deliveredAt: string | null;
}

export default function OrdersPage() {
  const { hijri } = useFormat();
  const tMarket = useT("market");
  const router = useRouter();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) { router.push("/login"); return; }
      const auth = { authorization: `Bearer ${session.access_token}` };
      try {
        const [res, mr] = await Promise.all([
          fetch("/api/market/orders", { headers: auth }),
          fetch("/api/me", { headers: auth }),
        ]);
        if (!res.ok) { setErr(tMarket("ordersLoadError")); return; }
        const data = (await res.json()) as { orders: Order[] };
        setOrders(data.orders);
        if (mr.ok) {
          const me = (await mr.json()) as { roles: string[] };
          setRoles(me.roles ?? []);
        }
      } catch {
        setErr(tMarket("ordersLoadError"));
      }
    })();
  }, [router, tMarket]);

  return (
    <AppShell roles={roles} title={tMarket("ordersTitle")} activeHref="/bidder">
      <div style={{ maxWidth: 700, margin: "0 auto", padding: "1rem", fontFamily: ui.font }}>
        <Button variant="ghost" onClick={() => router.push("/bidder")} style={{ marginBottom: "1rem" }}>
          <Arrow back /> {tMarket("crumbBaydar")}
        </Button>
        {err && <p style={{ color: ui.color.danger }}>{err}</p>}
        {orders === null ? (
          <div style={{ color: ui.color.muted }}>{tMarket("loading")}</div>
        ) : orders.length === 0 ? (
          <p style={{ color: ui.color.muted, textAlign: "center", marginTop: "3rem" }}>{tMarket("ordersEmpty")}</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {orders.map((o) => (
              <div
                key={o.id}
                style={{ background: ui.color.surface, borderRadius: ui.radius.lg, padding: "1rem", display: "flex", gap: "1rem", alignItems: "center" }}
              >
                {o.imageUrl && (
                  <img src={o.imageUrl} alt={o.itemName} style={{ width: 56, height: 56, objectFit: "cover", borderRadius: ui.radius.md, flexShrink: 0 }} />
                )}
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: ui.color.text }}>{o.itemName}</div>
                  <div style={{ color: ui.color.muted, fontSize: "0.85rem" }}>
                    {arNum(o.pricePaid)} {tMarket("storePoints")} · {hijri(o.createdAt.slice(0, 10))}
                  </div>
                </div>
                <div style={{ fontFamily: ui.font, fontSize: "0.85rem", color: o.deliveredAt ? ui.color.success : ui.color.warning }}>
                  {o.deliveredAt ? tMarket("ordersDelivered") : tMarket("ordersPending")}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
