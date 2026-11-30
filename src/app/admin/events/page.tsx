"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useMe } from "@/lib/useMe";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Button, Card, Badge, Field, Input, ui, sp } from "@/components/ui";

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
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleDateString("ar-SA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function AdminEventsPage() {
  const { me } = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    nameAr: "", place: "", departureAt: "", consentDeadline: "", pricePoints: "0",
    consentText: "", capacity: "", scope: "CIRCLES",
  });
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t = await tok();
    if (!t) { window.location.href = "/login"; return; }
    const res = await fetch("/api/events", { headers: { authorization: `Bearer ${t}` } });
    if (!res.ok) { setErr("تعذّر جلب الأحداث"); return; }
    const data = (await res.json()) as { events: EventSummary[] };
    setEvents(data.events);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createEvent() {
    const t = await tok();
    if (!t) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
        body: JSON.stringify({
          nameAr: form.nameAr,
          place: form.place,
          departureAt: new Date(form.departureAt).toISOString(),
          consentDeadline: new Date(form.consentDeadline).toISOString(),
          pricePoints: Number(form.pricePoints),
          consentText: form.consentText,
          capacity: form.capacity ? Number(form.capacity) : null,
          scope: form.scope,
        }),
      });
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        setErr(j.error ?? "خطأ في الإنشاء");
        return;
      }
      setCreating(false);
      setForm({ nameAr: "", place: "", departureAt: "", consentDeadline: "", pricePoints: "0", consentText: "", capacity: "", scope: "CIRCLES" });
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
      activeHref="/admin/events" title="الأحداث والرحلات">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: sp(4) }}>
        <h2 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>الأحداث والرحلات</h2>
        <Button onClick={() => setCreating(!creating)}>+ حدثٌ جديد</Button>
      </div>

      {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>}

      {creating && (
        <Card style={{ marginBottom: sp(5), borderColor: ui.color.primary }}>
          <h3 style={{ marginTop: 0 }}>إنشاء حدث جديد</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: sp(3) }}>
            <Field label="اسم الحدث">
              <Input value={form.nameAr} onChange={(e) => setForm((p) => ({ ...p, nameAr: e.target.value }))} placeholder="رحلة إلى الخيف" />
            </Field>
            <Field label="المكان">
              <Input value={form.place} onChange={(e) => setForm((p) => ({ ...p, place: e.target.value }))} placeholder="مسجد الخيف" />
            </Field>
            <Field label="وقت الانطلاق">
              <Input type="datetime-local" value={form.departureAt} onChange={(e) => setForm((p) => ({ ...p, departureAt: e.target.value }))} />
            </Field>
            <Field label="آخر موعد للموافقة">
              <Input type="datetime-local" value={form.consentDeadline} onChange={(e) => setForm((p) => ({ ...p, consentDeadline: e.target.value }))} />
            </Field>
            <Field label="السعر (نقاط) — ٠ = مجانيّ">
              <Input type="number" min={0} value={form.pricePoints} onChange={(e) => setForm((p) => ({ ...p, pricePoints: e.target.value }))} />
            </Field>
            <Field label="الطاقة الاستيعابيّة (اختياريّ)">
              <Input type="number" min={1} value={form.capacity} onChange={(e) => setForm((p) => ({ ...p, capacity: e.target.value }))} placeholder="بلا حدّ" />
            </Field>
            <Field label="النطاق">
              <select value={form.scope} onChange={(e) => setForm((p) => ({ ...p, scope: e.target.value }))}
                style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", background: ui.color.surface }}>
                <option value="CIRCLES">الحلقات</option>
                <option value="MUDDAKIR">المدّكر</option>
              </select>
            </Field>
          </div>
          <Field label="نصّ الشروط والأحكام (اختياريّ)">
            <textarea value={form.consentText} onChange={(e) => setForm((p) => ({ ...p, consentText: e.target.value }))}
              rows={3} style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", resize: "vertical" }} />
          </Field>
          <div style={{ display: "flex", gap: sp(2), marginTop: sp(3) }}>
            <Button onClick={() => void createEvent()} disabled={busy}>{busy ? "جارٍ…" : "إنشاء"}</Button>
            <Button variant="ghost" onClick={() => setCreating(false)}>إلغاء</Button>
          </div>
        </Card>
      )}

      {events === null && <p style={{ color: ui.color.muted }}>جارٍ التحميل…</p>}
      {events?.length === 0 && <p style={{ color: ui.color.muted }}>لا أحداث بعد.</p>}

      <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
        {events?.map((ev) => (
          <Card key={ev.eventMetaId} style={{ borderRight: `4px solid ${ev.publishedAt ? ui.color.success : ui.color.muted}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: sp(2) }}>
              <div>
                <h3 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{ev.nameAr}</h3>
                <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>{ev.place} · {fmt(ev.departureAt)}</p>
                <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                  آخر موعد: {fmt(ev.consentDeadline)} · السعر: {ev.pricePoints === 0 ? "مجانيّ" : `${ev.pricePoints} نقطة`}
                </p>
              </div>
              <div style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
                <Badge tone={ev.publishedAt ? "success" : "neutral"}>{ev.publishedAt ? "منشور" : "مسوّدة"}</Badge>
                <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>
                  {ev.approvedCount} موافقة / {ev.consentCount} ردود
                </span>
              </div>
            </div>
            <div style={{ display: "flex", gap: sp(2), marginTop: sp(3), flexWrap: "wrap" }}>
              {!ev.publishedAt && (
                <Button variant="primary" onClick={() => void publishEvent(ev.eventMetaId)}>نشر</Button>
              )}
              <Button variant="ghost" onClick={() => setSelected(selected === ev.eventMetaId ? null : ev.eventMetaId)}>
                {selected === ev.eventMetaId ? "إخفاء التفاصيل" : "عرض الموافقات"}
              </Button>
              <Link href={`/api/events/admin?eventMetaId=${ev.eventMetaId}&bus=1`}
                target="_blank"
                style={{ fontSize: ui.text.xs, color: ui.color.primary, alignSelf: "center", textDecoration: "none", border: `1px solid ${ui.color.border}`, padding: `${sp(1.5)} ${sp(3)}`, borderRadius: ui.radius.md }}>
                قائمة الحافلة
              </Link>
            </div>
            {selected === ev.eventMetaId && <ConsentPanel eventMetaId={ev.eventMetaId} />}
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
  if (!rows) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>جارٍ…</p>;
  if (!rows.length) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>لا ردود بعد.</p>;

  return (
    <div style={{ marginTop: sp(3), overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
        <thead>
          <tr style={{ background: ui.color.surface }}>
            {["الطالب", "القرار", "رقم الطوارئ", "التاريخ"].map((h) => (
              <th key={h} style={{ padding: sp(2), textAlign: "right", fontWeight: 700, borderBottom: `1px solid ${ui.color.border}` }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.consentId}>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}` }}>{r.studentId.slice(0, 8)}</td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}`, color: r.decision === "APPROVED" ? ui.color.success : ui.color.danger }}>
                {r.decision === "APPROVED" ? "موافق" : "رافض"}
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
