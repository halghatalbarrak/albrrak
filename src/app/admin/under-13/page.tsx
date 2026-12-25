"use client";

import { fill, INTL } from "@/lib/ui-format";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Badge, Card, Skeleton, sp, ui } from "@/components/ui";
import { useMe } from "@/lib/useMe";
import { useT, useLocale } from "@/i18n/useT";

interface Under13Row {
  id: string;
  name: string;
  birthDate: string | null;
  age: number | null;
  roles: string[];
  isActive: boolean;
  hasAuthAccount: boolean;
}

interface PageData {
  under13: Under13Row[];
  noBirthDate: Under13Row[];
}

const CRUMB_KEYS = [
  { label: "home", href: "/" },
  { label: "administration", href: "/admin" },
  { label: "under13" },
];

function RowCard({ r }: { r: Under13Row }) {
  const locale = useLocale();
  const tp = useT("pages");
  return (
    <Card data-testid="under13-row">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: sp(2) }}>
        <div>
          <span style={{ fontWeight: 700, fontSize: ui.text.base }}>{r.name}</span>
          <span style={{ marginInlineStart: sp(2), color: ui.color.muted, fontSize: ui.text.xs }}>
            {r.birthDate ? new Date(r.birthDate).toLocaleDateString(INTL[locale]) : tp("noBirthDate")}
            {r.age !== null ? fill(tp("yearsParen"), { p0: r.age }) : ""}
          </span>
        </div>
        <div style={{ display: "flex", gap: sp(1), flexWrap: "wrap" }}>
          {r.roles.map((role) => (
            <Badge key={role} tone="neutral">{role}</Badge>
          ))}
          <Badge tone={r.isActive ? "danger" : "neutral"}>
            {r.isActive ? tp("activeAgeBlocked") : tp("disabledM")}
          </Badge>
        </div>
      </div>
    </Card>
  );
}

export default function Under13Page() {
  const tp = useT("pages");
  const tUsers = useT("users");
  const { me } = useMe();
  const [data, setData] = useState<PageData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) return;
      const res = await fetch("/api/admin/under-13", {
        headers: { authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) { setErr(tUsers("under13ErrLoad")); return; }
      setData(await res.json() as PageData);
    })();
  }, [tUsers]);

  if (!me) return null;

  return (
    <AppShell roles={me.roles} userName={me.name ?? ""} activeHref="/admin" title={tp("under13Title")} crumbs={CRUMB_KEYS.map((x) => ({ ...x, label: tp(x.label) }))}>
      <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginBottom: sp(3) }}>
        {tUsers("under13Note")}
      </p>
      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      {data === null ? <Skeleton /> : (
        <>
          <h3 style={{ fontSize: ui.text.xs, fontWeight: 700, marginBottom: sp(2), marginTop: 0 }}>
            {fill(tp("under13N"), { p0: data.under13.length })}
          </h3>
          {data.under13.length === 0 ? (
            <Card><p style={{ color: ui.color.muted, textAlign: "center", margin: 0 }}>{tUsers("under13EmptyUnder")}</p></Card>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: sp(2), marginBottom: sp(4) }}>
              {data.under13.map((r) => <RowCard key={r.id} r={r} />)}
            </div>
          )}

          <h3 style={{ fontSize: ui.text.xs, fontWeight: 700, marginBottom: sp(2), marginTop: sp(4) }}>
            {fill(tp("noBirthDateN"), { p0: data.noBirthDate.length })}
          </h3>
          {data.noBirthDate.length === 0 ? (
            <Card><p style={{ color: ui.color.muted, textAlign: "center", margin: 0 }}>{tUsers("under13EmptyNoBd")}</p></Card>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
              {data.noBirthDate.map((r) => <RowCard key={r.id} r={r} />)}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
