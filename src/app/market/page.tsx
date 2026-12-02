"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { tMarket } from "@/i18n/ar/market";
import { AppShell, Card, Button, Skeleton, ui } from "@/components/ui";
import { arNum } from "@/lib/format";

interface BidderItem {
  id: string;
  nameAr: string;
  descriptionAr: string;
  imageUrl: string | null;
  pricePoints: number;
  stock: number | null;
}

export default function MarketPage() {
  const router = useRouter();
  const [items, setItems] = useState<BidderItem[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) { router.push("/login"); return; }
      const auth = { authorization: `Bearer ${session.access_token}` };
      try {
        const [ir, br, mr] = await Promise.all([
          fetch("/api/market/bidder", { headers: auth }),
          fetch("/api/me/balance", { headers: auth }),
          fetch("/api/me", { headers: auth }),
        ]);
        if (!ir.ok) { setErr(tMarket("storeLoadError")); return; }
        const data = (await ir.json()) as { items: BidderItem[] };
        setItems(data.items);
        if (br.ok) {
          const bal = (await br.json()) as { balance: number };
          setBalance(bal.balance);
        }
        if (mr.ok) {
          const me = (await mr.json()) as { roles: string[] };
          setRoles(me.roles ?? []);
        }
      } catch {
        setErr(tMarket("storeLoadError"));
      }
    })();
  }, [router]);

  if (err) return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: ui.font, color: ui.color.danger }}>
      {err}
    </div>
  );

  return (
    <AppShell roles={roles} title={tMarket("storeTitle")} activeHref="/market">
      <div style={{ maxWidth: 900, margin: "0 auto", padding: "1rem" }}>
        {balance !== null && (
          <p style={{ fontFamily: ui.font, color: ui.color.muted, marginBottom: "1rem" }}>
            {tMarket("storeBalance")}: <strong>{arNum(balance)}</strong> {tMarket("storePoints")}
          </p>
        )}
        {items === null ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "1rem" }}>
            {[1, 2, 3].map((k) => <Skeleton key={k} height={220} />)}
          </div>
        ) : items.length === 0 ? (
          <p style={{ fontFamily: ui.font, color: ui.color.muted, textAlign: "center", marginTop: "3rem" }}>
            {tMarket("storeEmpty")}
          </p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "1rem" }}>
            {items.map((item) => (
              <Card
                key={item.id}
                onClick={() => router.push(`/market/${item.id}`)}
                style={{ cursor: "pointer", display: "flex", flexDirection: "column", gap: "0.5rem" }}
              >
                {item.imageUrl && (
                  <img
                    src={item.imageUrl}
                    alt={item.nameAr}
                    style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: ui.radius.md }}
                  />
                )}
                <div style={{ fontFamily: ui.font, fontWeight: 700, color: ui.color.text }}>{item.nameAr}</div>
                {item.descriptionAr && (
                  <div style={{
                    fontFamily: ui.font, fontSize: "0.85rem", color: ui.color.muted,
                    overflow: "hidden", display: "-webkit-box",
                    WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
                  }}>
                    {item.descriptionAr}
                  </div>
                )}
                <div style={{ fontFamily: ui.font, color: ui.color.primary, fontWeight: 600, marginTop: "auto" }}>
                  {arNum(item.pricePoints)} {tMarket("storePoints")}
                </div>
                {balance !== null && (
                  <div style={{ fontFamily: ui.font, fontSize: "0.8rem", color: balance >= item.pricePoints ? ui.color.success : ui.color.danger }}>
                    {balance >= item.pricePoints ? tMarket("studentBidderAfford") : tMarket("storeBalanceShort")}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
        <div style={{ marginTop: "1.5rem" }}>
          <Button variant="ghost" onClick={() => router.push("/market/orders")}>
            {tMarket("ordersTitle")} ←
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
