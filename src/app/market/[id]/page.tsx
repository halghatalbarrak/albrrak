"use client";

import { Arrow } from "@/components/ui/Arrow";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useT } from "@/i18n/useT";
import { AppShell, Button, ui } from "@/components/ui";
import { arNum } from "@/lib/format";

interface ItemDetail {
  id: string;
  nameAr: string;
  descriptionAr: string;
  imageUrl: string | null;
  imageUrls: string[];
  pricePoints: number;
  stock: number | null;
  active: boolean;
}

export default function MarketItemPage() {
  const tMarket = useT("market");
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);
  const [bought, setBought] = useState(false);
  const [pendingGuardian, setPendingGuardian] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) { router.push("/login"); return; }
      setToken(session.access_token);
      const auth = { authorization: `Bearer ${session.access_token}` };
      try {
        const [ir, br, mr] = await Promise.all([
          fetch(`/api/market/items/${id}`, { headers: auth }),
          fetch("/api/me/balance", { headers: auth }),
          fetch("/api/me", { headers: auth }),
        ]);
        if (!ir.ok) { setErr(tMarket("errItemNotFound")); return; }
        setItem((await ir.json()) as ItemDetail);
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
  }, [id, router, tMarket]);

  async function handleBuy() {
    if (!token || !item) return;
    setBuying(true);
    setErr(null);
    try {
      const res = await fetch("/api/market/purchase", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ marketItemId: item.id }),
      });
      if (!res.ok) {
        const e = (await res.json()) as { message?: string };
        setErr(e.message ?? tMarket("storeBuyError"));
        return;
      }
      const result = (await res.json()) as { type?: string; balanceAfter?: number };
      if (result.type === "pending_guardian") {
        setPendingGuardian(true);
      } else {
        if (result.balanceAfter !== undefined) setBalance(result.balanceAfter);
        setBought(true);
      }
    } catch {
      setErr(tMarket("storeBuyError"));
    } finally {
      setBuying(false);
    }
  }

  const canAfford = balance !== null && item !== null && balance >= item.pricePoints;

  return (
    <AppShell roles={roles} title={item?.nameAr ?? tMarket("storeTitle")} activeHref="/market">
      <div style={{ maxWidth: 600, margin: "0 auto", padding: "1rem", fontFamily: ui.font }}>
        <Button variant="ghost" onClick={() => router.push("/market")} style={{ marginBottom: "1rem" }}>
          <Arrow back /> {tMarket("storeBack")}
        </Button>
        {err && <p style={{ color: ui.color.danger, marginBottom: "0.75rem" }}>{err}</p>}
        {item === null ? (
          <div style={{ background: ui.color.surface, borderRadius: ui.radius.lg, height: 300 }} />
        ) : (
          <div style={{ background: ui.color.surface, borderRadius: ui.radius.lg, padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
            {(item.imageUrls?.length > 0 || item.imageUrl) && (
              <img
                src={item.imageUrls?.[0] ?? item.imageUrl ?? ""}
                alt={item.nameAr}
                style={{ width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: ui.radius.md }}
              />
            )}
            <h2 style={{ margin: 0, color: ui.color.text }}>{item.nameAr}</h2>
            {item.descriptionAr && (
              <p style={{ color: ui.color.muted, margin: 0 }}>{item.descriptionAr}</p>
            )}
            <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap" }}>
              <span style={{ color: ui.color.primary, fontWeight: 700, fontSize: "1.1rem" }}>
                {arNum(item.pricePoints)} {tMarket("storePoints")}
              </span>
              {item.stock !== null && (
                <span style={{ color: ui.color.muted }}>
                  {tMarket("storeStock")}: {arNum(item.stock)} {tMarket("storeStockUnit")}
                </span>
              )}
            </div>
            {balance !== null && (
              <p style={{ color: canAfford ? ui.color.muted : ui.color.danger, margin: 0 }}>
                {tMarket("storeBalance")}: {arNum(balance)} {tMarket("storePoints")}
              </p>
            )}
            {bought ? (
              <p style={{ color: ui.color.success, fontWeight: 700 }}>{tMarket("storeBuySuccess")}</p>
            ) : pendingGuardian ? (
              <p style={{ color: ui.color.primary, fontWeight: 700 }} data-testid="pending-guardian-msg">
                {tMarket("storeRequestSent")}
              </p>
            ) : (
              <Button
                onClick={handleBuy}
                disabled={buying || !canAfford}
                data-testid="market-buy-btn"
              >
                {buying ? "…" : `${tMarket("storeBuy")} ${item ? arNum(item.pricePoints) : ""} ${tMarket("storePoints")}`}
              </Button>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
