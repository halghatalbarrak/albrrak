"use client";

import { Arrow } from "@/components/ui/Arrow";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useT } from "@/i18n/useT";
import { AppShell, Card, Button, Skeleton, ui } from "@/components/ui";
import { arNum } from "@/lib/format";

interface BidderItem {
  id: string;
  nameAr: string;
  descriptionAr: string;
  imageUrl: string | null;
  imageUrls?: string[];
  pricePoints: number;
  stock: number | null;
  categoryId: string | null;
}

interface Category { id: string; nameAr: string }

export default function MarketPage() {
  const tMarket = useT("market");
  const router = useRouter();
  const [items, setItems] = useState<BidderItem[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [catFilter, setCatFilter] = useState<string>("");

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) { router.push("/login"); return; }
      const auth = { authorization: `Bearer ${session.access_token}` };
      try {
        const [ir, br, mr, cr] = await Promise.all([
          fetch("/api/market/bidder", { headers: auth }),
          fetch("/api/me/balance", { headers: auth }),
          fetch("/api/me", { headers: auth }),
          fetch("/api/market/categories", { headers: auth }),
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
        if (cr.ok) {
          const cd = (await cr.json()) as { categories: Category[] };
          setCats(cd.categories ?? []);
        }
      } catch {
        setErr(tMarket("storeLoadError"));
      }
    })();
  }, [router, tMarket]);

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
        {/* فلتر التصنيف */}
        {cats.length > 0 && (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
            <button
              onClick={() => setCatFilter("")}
              style={{ padding: "0.3rem 0.8rem", borderRadius: 20, border: `1px solid ${ui.color.border}`, cursor: "pointer", fontFamily: ui.font, background: catFilter === "" ? ui.color.primary : ui.color.surface, color: catFilter === "" ? "#fff" : ui.color.text }}
            >{tMarket("storeCatAll")}</button>
            {cats.map((c) => (
              <button key={c.id} onClick={() => setCatFilter(c.id)}
                style={{ padding: "0.3rem 0.8rem", borderRadius: 20, border: `1px solid ${ui.color.border}`, cursor: "pointer", fontFamily: ui.font, background: catFilter === c.id ? ui.color.primary : ui.color.surface, color: catFilter === c.id ? "#fff" : ui.color.text }}
              >{c.nameAr}</button>
            ))}
          </div>
        )}
        {items === null ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "1rem" }}>
            {[1, 2, 3].map((k) => <Skeleton key={k} height={220} />)}
          </div>
        ) : items.filter((i) => !catFilter || i.categoryId === catFilter).length === 0 ? (
          <p style={{ fontFamily: ui.font, color: ui.color.muted, textAlign: "center", marginTop: "3rem" }}>
            {tMarket("storeEmpty")}
          </p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "1rem" }}>
            {items.filter((i) => !catFilter || i.categoryId === catFilter).map((item) => (
              <Card
                key={item.id}
                onClick={() => router.push(`/market/${item.id}`)}
                style={{ cursor: "pointer", display: "flex", flexDirection: "column", gap: "0.5rem" }}
              >
                {(item.imageUrls?.[0] ?? item.imageUrl) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.imageUrls?.[0] ?? item.imageUrl ?? ""}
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
            {tMarket("ordersTitle")} <Arrow />
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
