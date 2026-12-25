"use client";

import type { Locale } from "@/lib/locale";
import { fill, HIJRI, INTL } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Card, Badge, Button, ui, sp } from "@/components/ui";
import { useMe } from "@/lib/useMe";
import { useT, useLocale } from "@/i18n/useT";
import { upcomingFirst } from "@/lib/date-order";

interface EventSummary {
  eventMetaId: string;
  nameAr: string;
  place: string;
  departureAt: string;
  consentDeadline: string;
  pricePoints: number;
  publishedAt: string | null;
}

const TZ = "Asia/Riyadh";

function fmt(iso: string, locale: Locale) {
  return new Date(iso).toLocaleDateString(INTL[locale], { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

function fmtTime(iso: string, locale: Locale) {
  return new Date(iso).toLocaleTimeString(INTL[locale], { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

function fmtHijri(iso: string, locale: Locale) {
  return new Date(iso).toLocaleDateString(HIJRI[locale], { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function GuardianEventsPage() {
  const locale = useLocale();
  const tp = useT("pages");
  const t = useT("events");
  const { me } = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t = await tok();
    if (!t) { window.location.href = "/login"; return; }
    const res = await fetch("/api/events", { headers: { authorization: `Bearer ${t}` } });
    if (!res.ok) { setErr(tp("eventsLoadFailed")); return; }
    const data = (await res.json()) as { events: EventSummary[] };
    setEvents(data.events.filter((e) => e.publishedAt));
  }, [tp]);

  useEffect(() => { void load(); }, [load]);

  const isDeadlinePassed = (iso: string) => new Date(iso) < new Date();

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/guardian/events" title={t("pageTitle")}>
      <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: 0 }}>
        {t("guardianIntro")}
      </p>

      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      {events === null && <p style={{ color: ui.color.muted }}>{t("guardianLoading")}</p>}
      {events?.length === 0 && (
        <Card><p style={{ color: ui.color.muted, textAlign: "center", margin: 0 }}>{t("guardianEmpty")}</p></Card>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
        {events && upcomingFirst(events, (e) => e.departureAt, new Date()).map((ev) => {
          const passed = isDeadlinePassed(ev.consentDeadline);
          return (
            <Card key={ev.eventMetaId} style={{ borderRight: `4px solid ${passed ? ui.color.muted : ui.color.primary}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: sp(2) }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{ev.nameAr}</h3>
                  <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                    {ev.place} · {fmt(ev.departureAt, locale)} {fmtTime(ev.departureAt, locale)}
                  </p>
                  <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs, opacity: 0.75 }}>
                    {fmtHijri(ev.departureAt, locale)}
                  </p>
                  <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                    {t("lblLastDeadline")} {fmt(ev.consentDeadline, locale)} · {ev.pricePoints === 0 ? t("free") : fill(tp("pointsN"), { p0: ev.pricePoints })}
                  </p>
                </div>
                <div>
                  {passed
                    ? <Badge tone="neutral">{t("badgeDeadlinePassed")}</Badge>
                    : <Badge tone="primary">{t("badgeOpen")}</Badge>
                  }
                </div>
              </div>
              {!passed && (
                <div style={{ marginTop: sp(3) }}>
                  <Link href={`/guardian/consent?event=${ev.eventMetaId}`}>
                    <Button variant="primary">{t("btnConsent")}</Button>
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
