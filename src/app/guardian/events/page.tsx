"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Card, Badge, Button, ui, sp } from "@/components/ui";
import { useMe } from "@/lib/useMe";

interface EventSummary {
  eventMetaId: string;
  nameAr: string;
  place: string;
  departureAt: string;
  consentDeadline: string;
  pricePoints: number;
  publishedAt: string | null;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleDateString("ar-SA", { day: "numeric", month: "long", year: "numeric" });
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" });
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function GuardianEventsPage() {
  const { me } = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t = await tok();
    if (!t) { window.location.href = "/login"; return; }
    const res = await fetch("/api/events", { headers: { authorization: `Bearer ${t}` } });
    if (!res.ok) { setErr("تعذّر جلب الأحداث"); return; }
    const data = (await res.json()) as { events: EventSummary[] };
    setEvents(data.events.filter((e) => e.publishedAt));
  }, []);

  useEffect(() => { void load(); }, [load]);

  const isDeadlinePassed = (iso: string) => new Date(iso) < new Date();

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/guardian/events" title="الأحداث والرحلات">
      <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: 0 }}>
        تجد هنا الأحداث والرحلات التي تحتاج موافقتك. انقر على «سجّل موافقتك» لكلّ حدثٍ.
      </p>

      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      {events === null && <p style={{ color: ui.color.muted }}>جارٍ التحميل…</p>}
      {events?.length === 0 && (
        <Card><p style={{ color: ui.color.muted, textAlign: "center", margin: 0 }}>لا أحداث منشورة حاليًّا.</p></Card>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
        {events?.map((ev) => {
          const passed = isDeadlinePassed(ev.consentDeadline);
          return (
            <Card key={ev.eventMetaId} style={{ borderRight: `4px solid ${passed ? ui.color.muted : ui.color.primary}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: sp(2) }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{ev.nameAr}</h3>
                  <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                    {ev.place} · {fmt(ev.departureAt)} {fmtTime(ev.departureAt)}
                  </p>
                  <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                    آخر موعد للموافقة: {fmt(ev.consentDeadline)} · {ev.pricePoints === 0 ? "مجانيّ" : `${ev.pricePoints} نقطة`}
                  </p>
                </div>
                <div>
                  {passed
                    ? <Badge tone="neutral">انتهى الموعد</Badge>
                    : <Badge tone="primary">مفتوح</Badge>
                  }
                </div>
              </div>
              {!passed && (
                <div style={{ marginTop: sp(3) }}>
                  <Link href={`/guardian/consent?event=${ev.eventMetaId}`}>
                    <Button variant="primary">سجّل موافقتك</Button>
                  </Link>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </AppShell>
  );
}
