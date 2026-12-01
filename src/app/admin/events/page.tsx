"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useMe } from "@/lib/useMe";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Button, Card, Badge, Field, Input, ui, sp } from "@/components/ui";
import { eventsAr as t } from "@/i18n/ar/events";
import { InvitePanel } from "./_InvitePanel";

interface EventSummary {
  eventMetaId: string;
  marketItemId: string;
  nameAr: string;
  pricePoints: number;
  scope: string;
  place: string;
  departureAt: string;
  consentDeadline: string;
  publishedAt: string | null;
  capacity: number | null;
  consentCount: number;
  approvedCount: number;
  targetCircleIds: string[];
}

interface CircleOption {
  id: string;
  nameAr: string;
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const TZ = "Asia/Riyadh";

function fmt(iso: string) {
  return new Date(iso).toLocaleString("ar-SA", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function fmtHijri(iso: string) {
  return new Date(iso).toLocaleDateString("ar-SA-u-ca-islamic-umalqura", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

export default function AdminEventsPage() {
  const { me } = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    nameAr: "", place: "", departureAt: "", consentDeadline: "", pricePoints: "0",
    consentText: "", capacity: "", scope: "CIRCLES", targetCircleIds: [] as string[],
  });
  const [circles, setCircles] = useState<CircleOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedInvites, setSelectedInvites] = useState<string | null>(null);
  const [editingCircles, setEditingCircles] = useState<string | null>(null);
  const [editCircleIds, setEditCircleIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    const t = await tok();
    if (!t) { window.location.href = "/login"; return; }
    const res = await fetch("/api/events", { headers: { authorization: `Bearer ${t}` } });
    if (!res.ok) { setErr("تعذّر جلب الأحداث"); return; }
    const data = (await res.json()) as { events: EventSummary[] };
    setEvents(data.events);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function loadCircles() {
    if (circles.length) return;
    const tk = await tok();
    if (!tk) return;
    const res = await fetch("/api/admin/circles", { headers: { authorization: `Bearer ${tk}` } });
    if (!res.ok) return;
    const data = (await res.json()) as { circles: CircleOption[] };
    setCircles(data.circles);
  }

  function toggleCircle(id: string, selected: string[], setter: (v: string[]) => void) {
    setter(selected.includes(id) ? selected.filter((c) => c !== id) : [...selected, id]);
  }

  async function saveEventCircles(eventMetaId: string, ids: string[]) {
    const tk = await tok();
    if (!tk) return;
    const res = await fetch(`/api/events?circles=${encodeURIComponent(eventMetaId)}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ targetCircleIds: ids }),
    });
    if (!res.ok) { setErr(t.circlesErrSave); return; }
    setEditingCircles(null);
    await load();
  }

  async function createEvent() {
    const tk = await tok();
    if (!tk) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
        body: JSON.stringify({
          nameAr: form.nameAr,
          place: form.place,
          departureAt: new Date(form.departureAt).toISOString(),
          consentDeadline: new Date(form.consentDeadline).toISOString(),
          pricePoints: Number(form.pricePoints),
          consentText: form.consentText,
          capacity: form.capacity ? Number(form.capacity) : null,
          scope: form.scope,
          targetCircleIds: form.targetCircleIds,
        }),
      });
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        setErr(j.error ?? t.errCreate);
        return;
      }
      setCreating(false);
      setForm({ nameAr: "", place: "", departureAt: "", consentDeadline: "", pricePoints: "0", consentText: "", capacity: "", scope: "CIRCLES", targetCircleIds: [] });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function publishEvent(eventMetaId: string) {
    const t = await tok();
    if (!t) return;
    const res = await fetch(`/api/events?publish=${encodeURIComponent(eventMetaId)}`, {
      method: "POST",
      headers: { authorization: `Bearer ${t}` },
    });
    if (!res.ok) {
      const j = (await res.json()) as { error?: string };
      setErr(j.error ?? "خطأ في النشر");
      return;
    }
    await load();
  }

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/admin/events" title={t.pageTitle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: sp(4) }}>
        <h2 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{t.listHeading}</h2>
        <Button onClick={() => setCreating(!creating)}>{t.btnNewEvent}</Button>
      </div>

      {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>}

      {creating && (
        <Card style={{ marginBottom: sp(5), borderColor: ui.color.primary }}>
          <h3 style={{ marginTop: 0 }}>{t.createHeading}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: sp(3) }}>
            <Field label={t.fieldName}>
              <Input value={form.nameAr} onChange={(e) => setForm((p) => ({ ...p, nameAr: e.target.value }))} placeholder={t.fieldNamePlaceholder} />
            </Field>
            <Field label={t.fieldPlace}>
              <Input value={form.place} onChange={(e) => setForm((p) => ({ ...p, place: e.target.value }))} placeholder={t.fieldPlacePlaceholder} />
            </Field>
            <Field label={t.fieldDeparture}>
              <Input type="datetime-local" value={form.departureAt} onChange={(e) => setForm((p) => ({ ...p, departureAt: e.target.value }))} />
            </Field>
            <Field label={t.fieldDeadline}>
              <Input type="datetime-local" value={form.consentDeadline} onChange={(e) => setForm((p) => ({ ...p, consentDeadline: e.target.value }))} />
            </Field>
            <Field label={t.fieldPrice}>
              <Input type="number" min={0} value={form.pricePoints} onChange={(e) => setForm((p) => ({ ...p, pricePoints: e.target.value }))} />
            </Field>
            <Field label={t.fieldCapacity}>
              <Input type="number" min={1} value={form.capacity} onChange={(e) => setForm((p) => ({ ...p, capacity: e.target.value }))} placeholder={t.fieldCapacityPlaceholder} />
            </Field>
            <Field label={t.fieldScope}>
              <select value={form.scope} onChange={(e) => setForm((p) => ({ ...p, scope: e.target.value }))}
                style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", background: ui.color.surface }}>
                <option value="CIRCLES">{t.scopeCircles}</option>
                <option value="MUDDAKIR">{t.scopeMuddakir}</option>
              </select>
            </Field>
          </div>
          <Field label={t.fieldTargetCircles}>
            <CircleCheckboxList
              circles={circles}
              selected={form.targetCircleIds}
              onToggle={(id) => toggleCircle(id, form.targetCircleIds, (v) => setForm((p) => ({ ...p, targetCircleIds: v })))}
              onOpen={() => void loadCircles()}
            />
          </Field>
          <Field label={t.fieldTerms}>
            <textarea value={form.consentText} onChange={(e) => setForm((p) => ({ ...p, consentText: e.target.value }))}
              rows={3} style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", resize: "vertical" }} />
          </Field>
          <div style={{ display: "flex", gap: sp(2), marginTop: sp(3) }}>
            <Button onClick={() => void createEvent()} disabled={busy}>{busy ? t.btnCreating : t.btnCreate}</Button>
            <Button variant="ghost" onClick={() => setCreating(false)}>{t.btnCancel}</Button>
          </div>
        </Card>
      )}

      {events === null && <p style={{ color: ui.color.muted }}>{t.loading}</p>}
      {events?.length === 0 && <p style={{ color: ui.color.muted }}>{t.empty}</p>}

      <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
        {events?.map((ev) => (
          <Card key={ev.eventMetaId} style={{ borderRight: `4px solid ${ev.publishedAt ? ui.color.success : ui.color.muted}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: sp(2) }}>
              <div>
                <h3 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{ev.nameAr}</h3>
                <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                  {ev.place} · {fmt(ev.departureAt)}
                </p>
                <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs, opacity: 0.75 }}>
                  {fmtHijri(ev.departureAt)}
                </p>
                <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                  {t.lblDeadlineShort} {fmt(ev.consentDeadline)} · {t.lblPriceShort} {ev.pricePoints === 0 ? t.free : `${ev.pricePoints} نقطة`}
                </p>
              </div>
              <div style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
                <Badge tone={ev.publishedAt ? "success" : "neutral"}>{ev.publishedAt ? t.badgePublished : t.badgeDraft}</Badge>
                <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>
                  {ev.approvedCount} {t.statsLabel} {ev.consentCount}
                </span>
              </div>
            </div>
            <div style={{ display: "flex", gap: sp(2), marginTop: sp(3), flexWrap: "wrap" }}>
              {!ev.publishedAt && (
                <Button variant="primary" onClick={() => void publishEvent(ev.eventMetaId)}>{t.btnPublish}</Button>
              )}
              <Button variant="ghost" onClick={() => setSelected(selected === ev.eventMetaId ? null : ev.eventMetaId)}>
                {selected === ev.eventMetaId ? t.btnHideConsents : t.btnShowConsents}
              </Button>
              {ev.publishedAt && (
                <Button
                  variant="ghost"
                  onClick={() => setSelectedInvites(selectedInvites === ev.eventMetaId ? null : ev.eventMetaId)}
                >
                  {selectedInvites === ev.eventMetaId ? t.btnHideInvites : t.btnInvites}
                </Button>
              )}
              <Button
                variant="ghost"
                aria-label={t.btnEditCircles}
                onClick={() => {
                  void loadCircles();
                  if (editingCircles === ev.eventMetaId) {
                    setEditingCircles(null);
                  } else {
                    setEditingCircles(ev.eventMetaId);
                    setEditCircleIds(ev.targetCircleIds ?? []);
                  }
                }}
              >
                {editingCircles === ev.eventMetaId ? t.btnCancelCircles : t.btnEditCircles}
                {editingCircles !== ev.eventMetaId && ev.targetCircleIds?.length
                  ? ` (${ev.targetCircleIds.length})`
                  : ""}
              </Button>
              <Link href={`/api/events/admin?eventMetaId=${ev.eventMetaId}&bus=1`}
                target="_blank"
                style={{ fontSize: ui.text.xs, color: ui.color.primary, alignSelf: "center", textDecoration: "none", border: `1px solid ${ui.color.border}`, padding: `${sp(1.5)} ${sp(3)}`, borderRadius: ui.radius.md }}>
                {t.btnBusList}
              </Link>
            </div>
            {editingCircles === ev.eventMetaId && (
              <div style={{ marginTop: sp(3), padding: sp(3), background: ui.color.surface, borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}` }}
                   data-testid="edit-circles-panel">
                <p style={{ margin: `0 0 ${sp(2)}`, fontWeight: 700, fontSize: ui.text.xs }}>{t.fieldTargetCircles}</p>
                <CircleCheckboxList
                  circles={circles}
                  selected={editCircleIds}
                  onToggle={(id) => toggleCircle(id, editCircleIds, setEditCircleIds)}
                  onOpen={() => void loadCircles()}
                />
                <div style={{ display: "flex", gap: sp(2), marginTop: sp(2) }}>
                  <Button onClick={() => void saveEventCircles(ev.eventMetaId, editCircleIds)}>{t.btnSaveCircles}</Button>
                  <Button variant="ghost" onClick={() => setEditingCircles(null)}>{t.btnCancelCircles}</Button>
                </div>
              </div>
            )}
            {selected === ev.eventMetaId && <ConsentPanel eventMetaId={ev.eventMetaId} />}
            {selectedInvites === ev.eventMetaId && (
              <InvitePanel eventMetaId={ev.eventMetaId} eventNameAr={ev.nameAr} />
            )}
          </Card>
        ))}
      </div>
    </AppShell>
  );
}

function ConsentPanel({ eventMetaId }: { eventMetaId: string }) {
  const [rows, setRows] = useState<{ consentId: string; studentId: string; decision: string; emergencyPhone: string; createdAt: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const t = await tok();
      if (!t) return;
      const res = await fetch(`/api/events/admin?eventMetaId=${eventMetaId}`, {
        headers: { authorization: `Bearer ${t}` },
      });
      if (!res.ok) { setErr("تعذّر الجلب"); return; }
      const data = (await res.json()) as { consents: typeof rows };
      setRows(data.consents);
    })();
  }, [eventMetaId]);

  if (err) return <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>;
  if (!rows) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t.consentLoading}</p>;
  if (!rows.length) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t.consentEmpty}</p>;

  return (
    <div style={{ marginTop: sp(3), overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
        <thead>
          <tr style={{ background: ui.color.surface }}>
            {[t.colStudent, t.colDecision, t.colPhone, t.colDate].map((h) => (
              <th key={h} style={{ padding: sp(2), textAlign: "right", fontWeight: 700, borderBottom: `1px solid ${ui.color.border}` }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.consentId}>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}` }}>{r.studentId.slice(0, 8)}</td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}`, color: r.decision === "APPROVED" ? ui.color.success : ui.color.danger }}>
                {r.decision === "APPROVED" ? t.decisionApproved : t.decisionRejected}
              </td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}`, direction: "ltr" }}>{r.emergencyPhone}</td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}` }}>{new Date(r.createdAt).toLocaleDateString("ar-SA")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CircleCheckboxList({
  circles, selected, onToggle, onOpen,
}: {
  circles: CircleOption[];
  selected: string[];
  onToggle: (id: string) => void;
  onOpen: () => void;
}) {
  useEffect(() => { onOpen(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!circles.length) {
    return <p style={{ color: ui.color.muted, fontSize: ui.text.xs, margin: 0 }}>{t.circlesLoading}</p>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: sp(1), maxHeight: 200, overflowY: "auto", border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md, padding: sp(2) }}
         data-testid="circle-checkbox-list">
      {circles.map((c) => (
        <label key={c.id} style={{ display: "flex", alignItems: "center", gap: sp(2), cursor: "pointer", fontSize: ui.text.xs }}>
          <input
            type="checkbox"
            value={c.id}
            checked={selected.includes(c.id)}
            onChange={() => onToggle(c.id)}
            data-testid={`circle-cb-${c.id}`}
          />
          {c.nameAr}
        </label>
      ))}
    </div>
  );
}
