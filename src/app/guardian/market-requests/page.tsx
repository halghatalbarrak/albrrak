"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useT } from "@/i18n/useT";
import { AppShell, Card, Button, ui } from "@/components/ui";
import { arNum, fmtDate } from "@/lib/format";

interface PendingRequest {
  id: string;
  studentName: string;
  itemName: string;
  imageUrl: string | null;
  pricePaid: number;
  requestedAt: string;
}

export default function GuardianMarketRequestsPage() {
  const tMarket = useT("market");
  const router = useRouter();
  const [requests, setRequests] = useState<PendingRequest[] | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) { router.push("/login"); return; }
      setToken(session.access_token);
      const auth = { authorization: `Bearer ${session.access_token}` };
      try {
        const [rr, mr] = await Promise.all([
          fetch("/api/guardian/market-requests", { headers: auth }),
          fetch("/api/me", { headers: auth }),
        ]);
        if (!rr.ok) { setErr(tMarket("guardianRequestsLoadError")); return; }
        const data = (await rr.json()) as { requests: PendingRequest[] };
        setRequests(data.requests ?? []);
        if (mr.ok) {
          const me = (await mr.json()) as { roles: string[] };
          setRoles(me.roles ?? []);
        }
      } catch { setErr(tMarket("guardianRequestsLoadError")); }
    })();
  }, [router, tMarket]);

  async function handleAction(id: string, action: "approve" | "reject") {
    if (!token) return;
    setActing(id + action);
    setErr(null);
    try {
      const res = await fetch(`/api/guardian/market-requests/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const e = (await res.json()) as { message?: string };
        setErr(e.message ?? tMarket("guardianRequestApproveErr"));
        return;
      }
      setRequests((prev) => prev?.filter((r) => r.id !== id) ?? null);
    } catch { setErr(tMarket("guardianRequestApproveErr")); }
    finally { setActing(null); }
  }

  return (
    <AppShell roles={roles} title={tMarket("guardianRequestsTitle")} activeHref="/guardian">
      <div style={{ maxWidth: 700, margin: "0 auto", padding: "1rem", fontFamily: ui.font }}>
        {err && <p style={{ color: ui.color.danger, marginBottom: "1rem" }}>{err}</p>}
        {requests === null ? (
          <p style={{ color: ui.color.muted }}>{tMarket("loading")}</p>
        ) : requests.length === 0 ? (
          <p style={{ color: ui.color.muted, textAlign: "center", marginTop: "3rem" }}>
            {tMarket("guardianRequestsEmpty")}
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {requests.map((r) => (
              <Card key={r.id} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
                  {r.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.imageUrl} alt={r.itemName} style={{ width: 60, height: 60, objectFit: "cover", borderRadius: ui.radius.md }} />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, color: ui.color.text }}>{r.itemName}</div>
                    <div style={{ color: ui.color.muted, fontSize: "0.9rem" }}>
                      {tMarket("guardianRequestStudent")}: {r.studentName}
                    </div>
                    <div style={{ color: ui.color.primary, fontWeight: 600 }}>
                      {arNum(r.pricePaid)} {tMarket("storePoints")}
                    </div>
                    <div style={{ color: ui.color.muted, fontSize: "0.8rem" }}>
                      {fmtDate(r.requestedAt.slice(0, 10), "ar")}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.75rem" }}>
                  <Button
                    onClick={() => handleAction(r.id, "approve")}
                    disabled={acting !== null}
                    data-testid={`approve-${r.id}`}
                  >
                    {acting === r.id + "approve" ? tMarket("guardianRequestApproving") : tMarket("guardianRequestApprove")}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => handleAction(r.id, "reject")}
                    disabled={acting !== null}
                    data-testid={`reject-${r.id}`}
                  >
                    {acting === r.id + "reject" ? tMarket("guardianRequestApproving") : tMarket("guardianRequestReject")}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
