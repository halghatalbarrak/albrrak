"use client";

import type { Locale } from "@/lib/locale";
import { useFormat } from "@/i18n/useFormat";
import { fill, HIJRI, INTL } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";
import { useOpenedInView } from "@/lib/useListPlace";
import Link from "next/link";
import { useMe } from "@/lib/useMe";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Button, Card, Badge, Field, Input, ui, sp, DateInput, inputStyle } from "@/components/ui";
import { useT, useLocale } from "@/i18n/useT";
import { InvitePanel } from "./_InvitePanel";
import { upcomingFirst } from "@/lib/date-order";

interface ProgramItem {
  time: string;
  icon: string;
  titleAr: string;
}

interface EventSummary {
  eventMetaId: string;
  marketItemId: string;
  nameAr: string;
  pricePoints: number;
  scope: string;
  place: string;
  departureAt: string;
  returnAt: string | null;
  meetingPoint: string | null;
  whatToBring: string | null;
  supervisorNames: string[];
  consentDeadline: string;
  publishedAt: string | null;
  capacity: number | null;
  consentCount: number;
  approvedCount: number;
  targetCircleIds: string[];
  consentText: string;
  program: ProgramItem[];
}

interface CircleOption {
  id: string;
  nameAr: string;
}

type CircleMode = "all" | "specific";

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const TZ = "Asia/Riyadh";

function fmt(iso: string, locale: Locale) {
  return new Date(iso).toLocaleString(INTL[locale], { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function fmtHijri(iso: string, locale: Locale) {
  return new Date(iso).toLocaleDateString(HIJRI[locale], { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

/** تحويل datetime-local (YYYY-MM-DDTHH:MM) المُدخَل بتوقيت الرياض (UTC+3) إلى ISO UTC */
function localRiyadhToIso(localDt: string): string {
  if (!localDt) return "";
  return new Date(`${localDt}:00+03:00`).toISOString();
}

/** تحويل ISO UTC إلى قيمة datetime-local بتوقيت الرياض (للحقول التعديلية) */
function isoToLocalRiyadh(iso: string): string {
  const local = new Date(iso).toLocaleString("sv-SE", { timeZone: TZ });
  return local.slice(0, 16).replace(" ", "T");
}

const EMPTY_FORM = {
  nameAr: "", place: "", departureAt: "", returnAt: "", meetingPoint: "", whatToBring: "",
  consentDeadline: "", pricePoints: "0",
  consentText: "", capacity: "", scope: "CIRCLES", targetCircleIds: [] as string[], circleMode: "all" as CircleMode,
  program: [] as ProgramItem[],
};

export default function AdminEventsPage() {
  const locale = useLocale();
  const { comma } = useFormat();
  const tp = useT("pages");
  const { counted } = useFormat();
  const t = useT("events");
  const { me } = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [circles, setCircles] = useState<CircleOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedInvites, setSelectedInvites] = useState<string | null>(null);
  const opened = useOpenedInView<HTMLDivElement>(selected);
  const openedInvites = useOpenedInView<HTMLDivElement>(selectedInvites);

  const load = useCallback(async () => {
    const t = await tok();
    if (!t) { window.location.href = "/login"; return; }
    const res = await fetch("/api/events", { headers: { authorization: `Bearer ${t}` } });
    if (!res.ok) { setErr(tp("eventsLoadFailed")); return; }
    const data = (await res.json()) as { events: EventSummary[] };
    setEvents(data.events);
  }, [tp]);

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

  function toggleCircle(id: string, selectedIds: string[], setter: (v: string[]) => void) {
    setter(selectedIds.includes(id) ? selectedIds.filter((c) => c !== id) : [...selectedIds, id]);
  }

  function openCreate() {
    setForm(EMPTY_FORM);
    setEditingEventId(null);
    setFormMode("create");
    void loadCircles();
  }

  function openEdit(ev: EventSummary) {
    setForm({
      nameAr: ev.nameAr,
      place: ev.place,
      departureAt: isoToLocalRiyadh(ev.departureAt),
      returnAt: ev.returnAt ? isoToLocalRiyadh(ev.returnAt) : "",
      meetingPoint: ev.meetingPoint ?? "",
      whatToBring: ev.whatToBring ?? "",
      consentDeadline: isoToLocalRiyadh(ev.consentDeadline),
      pricePoints: String(ev.pricePoints),
      consentText: ev.consentText ?? "",
      capacity: ev.capacity !== null ? String(ev.capacity) : "",
      scope: ev.scope,
      targetCircleIds: ev.targetCircleIds ?? [],
      circleMode: (ev.targetCircleIds?.length ? "specific" : "all") as CircleMode,
      program: ev.program ?? [],
    });
    setEditingEventId(ev.eventMetaId);
    setFormMode("edit");
    void loadCircles();
  }

  function closeForm() { setFormMode("closed"); setEditingEventId(null); }

  async function submitForm() {
    const tk = await tok();
    if (!tk) return;
    setBusy(true);
    setErr(null);
    const targetCircleIds = form.circleMode === "all" ? [] : form.targetCircleIds;
    try {
      if (formMode === "edit" && editingEventId) {
        const res = await fetch(`/api/events?event=${encodeURIComponent(editingEventId)}`, {
          method: "PATCH",
          headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
          body: JSON.stringify({
            nameAr: form.nameAr,
            place: form.place,
            departureAt: localRiyadhToIso(form.departureAt),
            returnAt: form.returnAt ? localRiyadhToIso(form.returnAt) : null,
            meetingPoint: form.meetingPoint.trim() || null,
            whatToBring: form.whatToBring.trim() || null,
            consentDeadline: localRiyadhToIso(form.consentDeadline),
            pricePoints: Number(form.pricePoints),
            consentText: form.consentText,
            capacity: form.capacity ? Number(form.capacity) : null,
            scope: form.scope,
            targetCircleIds,
            program: form.program,
          }),
        });
        if (!res.ok) { const j = (await res.json()) as { error?: string }; setErr(j.error ?? t("errSaveEdit")); return; }
      } else {
        const res = await fetch("/api/events", {
          method: "POST",
          headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
          body: JSON.stringify({
            nameAr: form.nameAr,
            place: form.place,
            departureAt: localRiyadhToIso(form.departureAt),
            returnAt: form.returnAt ? localRiyadhToIso(form.returnAt) : null,
            meetingPoint: form.meetingPoint.trim() || null,
            whatToBring: form.whatToBring.trim() || null,
            consentDeadline: localRiyadhToIso(form.consentDeadline),
            pricePoints: Number(form.pricePoints),
            consentText: form.consentText,
            capacity: form.capacity ? Number(form.capacity) : null,
            scope: form.scope,
            targetCircleIds,
            program: form.program,
          }),
        });
        if (!res.ok) { const j = (await res.json()) as { error?: string }; setErr(j.error ?? t("errCreate")); return; }
      }
      closeForm();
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
      setErr(j.error ?? tp("publishFailed"));
      return;
    }
    await load();
  }

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/admin/events" title={t("pageTitle")}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: sp(4) }}>
        <h2 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{t("listHeading")}</h2>
        <Button onClick={openCreate}>{t("btnNewEvent")}</Button>
      </div>

      {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>}

      {formMode !== "closed" && (
        <Card style={{ marginBottom: sp(5), borderColor: ui.color.primary }}>
          <h3 style={{ marginTop: 0 }}>{formMode === "edit" ? t("editHeading") : t("createHeading")}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: sp(3) }}>
            <Field label={t("fieldName")}>
              <Input value={form.nameAr} onChange={(e) => setForm((p) => ({ ...p, nameAr: e.target.value }))} placeholder={t("fieldNamePlaceholder")} />
            </Field>
            <Field label={t("fieldPlace")}>
              <Input value={form.place} onChange={(e) => setForm((p) => ({ ...p, place: e.target.value }))} placeholder={t("fieldPlacePlaceholder")} />
            </Field>
            <Field label={t("fieldDeparture")}>
              <DateInput style={inputStyle} type="datetime-local" value={form.departureAt} onChange={(e) => setForm((p) => ({ ...p, departureAt: e.target.value }))} />
            </Field>
            <Field label={t("fieldReturn")}>
              <DateInput style={inputStyle} type="datetime-local" value={form.returnAt} onChange={(e) => setForm((p) => ({ ...p, returnAt: e.target.value }))} />
            </Field>
            <Field label={t("fieldMeetingPoint")}>
              <Input value={form.meetingPoint} onChange={(e) => setForm((p) => ({ ...p, meetingPoint: e.target.value }))} placeholder={t("fieldMeetingPointPlaceholder")} />
            </Field>
            <Field label={t("fieldWhatToBring")}>
              <Input value={form.whatToBring} onChange={(e) => setForm((p) => ({ ...p, whatToBring: e.target.value }))} placeholder={t("fieldWhatToBringPlaceholder")} />
            </Field>
            <Field label={t("fieldDeadline")}>
              <DateInput style={inputStyle} type="datetime-local" value={form.consentDeadline} onChange={(e) => setForm((p) => ({ ...p, consentDeadline: e.target.value }))} />
            </Field>
            <Field label={t("fieldPrice")}>
              <Input type="number" min={0} value={form.pricePoints} onChange={(e) => setForm((p) => ({ ...p, pricePoints: e.target.value }))} />
            </Field>
            <Field label={t("fieldCapacity")}>
              <Input type="number" min={1} value={form.capacity} onChange={(e) => setForm((p) => ({ ...p, capacity: e.target.value }))} placeholder={t("fieldCapacityPlaceholder")} />
            </Field>
            <Field label={t("fieldScope")}>
              <select value={form.scope} onChange={(e) => setForm((p) => ({ ...p, scope: e.target.value }))}
                style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", background: ui.color.surface }}>
                <option value="CIRCLES">{t("scopeCircles")}</option>
                <option value="MUDDAKIR">{t("scopeMuddakir")}</option>
              </select>
            </Field>
          </div>
          <Field label={t("fieldTargetCircles")}>
            <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
              <div style={{ display: "flex", gap: sp(4) }}>
                <label style={{ display: "flex", alignItems: "center", gap: sp(1), cursor: "pointer" }}>
                  <input type="radio" checked={form.circleMode === "all"} onChange={() => setForm((p) => ({ ...p, circleMode: "all" }))} />
                  <span style={{ fontSize: ui.text.xs }}>{t("circlesModeAll")}</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: sp(1), cursor: "pointer" }}>
                  <input type="radio" checked={form.circleMode === "specific"} onChange={() => setForm((p) => ({ ...p, circleMode: "specific" }))} />
                  <span style={{ fontSize: ui.text.xs }}>{t("circlesModeSpecific")}</span>
                </label>
              </div>
              {form.circleMode === "specific" && (
                <CircleCheckboxList
                  circles={circles}
                  selected={form.targetCircleIds}
                  onToggle={(id) => toggleCircle(id, form.targetCircleIds, (v) => setForm((p) => ({ ...p, targetCircleIds: v })))}
                  onOpen={() => void loadCircles()}
                />
              )}
            </div>
          </Field>
          <Field label={t("fieldTerms")}>
            <textarea value={form.consentText} onChange={(e) => setForm((p) => ({ ...p, consentText: e.target.value }))}
              rows={3} style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", resize: "vertical" }} />
          </Field>
          <Field label={t("fieldProgram")}>
            <div style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
              {form.program.map((item, i) => (
                <div key={i} style={{ display: "flex", gap: sp(1), alignItems: "center" }}>
                  <Input
                    style={{ width: 80, flexShrink: 0 }}
                    value={item.time}
                    onChange={(e) => setForm((p) => { const prog = [...p.program]; prog[i] = { ...prog[i], time: e.target.value }; return { ...p, program: prog }; })}
                    placeholder={t("programItemTime")}
                  />
                  <Input
                    style={{ width: 56, flexShrink: 0, textAlign: "center" }}
                    value={item.icon}
                    onChange={(e) => setForm((p) => { const prog = [...p.program]; prog[i] = { ...prog[i], icon: e.target.value }; return { ...p, program: prog }; })}
                    placeholder={t("programItemIcon")}
                  />
                  <Input
                    style={{ flex: 1 }}
                    value={item.titleAr}
                    onChange={(e) => setForm((p) => { const prog = [...p.program]; prog[i] = { ...prog[i], titleAr: e.target.value }; return { ...p, program: prog }; })}
                    placeholder={t("programItemTitle")}
                  />
                  <Button variant="ghost" onClick={() => setForm((p) => ({ ...p, program: p.program.filter((_, j) => j !== i) }))}>✕</Button>
                </div>
              ))}
              <div>
                <Button variant="ghost" onClick={() => setForm((p) => ({ ...p, program: [...p.program, { time: "", icon: "", titleAr: "" }] }))}>
                  {t("programAddItem")}
                </Button>
              </div>
            </div>
          </Field>
          <div style={{ display: "flex", gap: sp(2), marginTop: sp(3) }}>
            <Button onClick={() => void submitForm()} disabled={busy}>
              {busy ? t("btnCreating") : formMode === "edit" ? t("btnSaveEdit") : t("btnCreate")}
            </Button>
            <Button variant="ghost" onClick={closeForm}>{formMode === "edit" ? t("btnCancelEdit") : t("btnCancel")}</Button>
          </div>
        </Card>
      )}

      {events === null && <p style={{ color: ui.color.muted }}>{t("loading")}</p>}
      {events?.length === 0 && <p style={{ color: ui.color.muted }}>{t("empty")}</p>}

      <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
        {events && upcomingFirst(events, (e) => e.departureAt, new Date()).map((ev) => (
          <Card key={ev.eventMetaId} ref={selected === ev.eventMetaId ? opened : selectedInvites === ev.eventMetaId ? openedInvites : undefined} style={{ borderRight: `4px solid ${ev.publishedAt ? ui.color.success : ui.color.muted}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: sp(2) }}>
              <div>
                <h3 style={{ margin: 0, fontSize: ui.text.lg, fontWeight: 700 }}>{ev.nameAr}</h3>
                <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                  {ev.place} · {fmt(ev.departureAt, locale)}
                </p>
                <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs, opacity: 0.75 }}>
                  {fmtHijri(ev.departureAt, locale)}
                </p>
                <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                  {t("lblDeadlineShort")} {fmt(ev.consentDeadline, locale)} · {t("lblPriceShort")} {ev.pricePoints === 0 ? t("free") : fill(tp("pointsN"), { p0: ev.pricePoints })}
                </p>
                <p style={{ margin: `2px 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>
                  {ev.targetCircleIds?.length
                    ? fill(t("targetCirclesSpecific"), { names: circles.filter((c) => ev.targetCircleIds.includes(c.id)).map((c) => c.nameAr).join(comma) || counted(ev.targetCircleIds.length, "circle") })
                    : t("targetCirclesAll")}
                </p>
              </div>
              <div style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
                <Badge tone={ev.publishedAt ? "success" : "neutral"}>{ev.publishedAt ? t("badgePublished") : t("badgeDraft")}</Badge>
                <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>
                  {ev.approvedCount} {t("statsLabel")} {ev.consentCount}
                </span>
              </div>
            </div>
            <div style={{ display: "flex", gap: sp(2), marginTop: sp(3), flexWrap: "wrap" }}>
              {!ev.publishedAt && (
                <Button variant="primary" onClick={() => void publishEvent(ev.eventMetaId)}>{t("btnPublish")}</Button>
              )}
              <Button variant="ghost" onClick={() => openEdit(ev)}>{t("btnEdit")}</Button>
              <Button variant="ghost" onClick={() => setSelected(selected === ev.eventMetaId ? null : ev.eventMetaId)}>
                {selected === ev.eventMetaId ? t("btnHideConsents") : t("btnShowConsents")}
              </Button>
              {ev.publishedAt && (
                <Button
                  variant="ghost"
                  onClick={() => setSelectedInvites(selectedInvites === ev.eventMetaId ? null : ev.eventMetaId)}
                >
                  {selectedInvites === ev.eventMetaId ? t("btnHideInvites") : t("btnInvites")}
                </Button>
              )}
              <Link href={`/admin/events/${ev.eventMetaId}/bus-list`}
                target="_blank"
                style={{ fontSize: ui.text.xs, color: ui.color.primary, alignSelf: "center", textDecoration: "none", border: `1px solid ${ui.color.border}`, padding: `${sp(1.5)} ${sp(3)}`, borderRadius: ui.radius.md }}>
                {t("btnBusList")}
              </Link>
            </div>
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
  const locale = useLocale();
  const tp = useT("pages");
  const t = useT("events");
  const [rows, setRows] = useState<{ consentId: string; studentId: string; decision: string; emergencyPhone: string; createdAt: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const t = await tok();
      if (!t) return;
      const res = await fetch(`/api/events/admin?eventMetaId=${eventMetaId}`, {
        headers: { authorization: `Bearer ${t}` },
      });
      if (!res.ok) { setErr(tp("fetchFailed")); return; }
      const data = (await res.json()) as { consents: typeof rows };
      setRows(data.consents);
    })();
  }, [eventMetaId, tp]);

  if (err) return <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>;
  if (!rows) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("consentLoading")}</p>;
  if (!rows.length) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("consentEmpty")}</p>;

  return (
    <div style={{ marginTop: sp(3), overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
        <thead>
          <tr style={{ background: ui.color.surface }}>
            {[t("colStudent"), t("colDecision"), t("colPhone"), t("colDate")].map((h) => (
              <th key={h} style={{ padding: sp(2), textAlign: "right", fontWeight: 700, borderBottom: `1px solid ${ui.color.border}` }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.consentId}>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}` }}>{r.studentId.slice(0, 8)}</td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}`, color: r.decision === "APPROVED" ? ui.color.success : ui.color.danger }}>
                {r.decision === "APPROVED" ? t("decisionApproved") : t("decisionRejected")}
              </td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}`, direction: "ltr" }}>{r.emergencyPhone}</td>
              <td style={{ padding: sp(2), borderBottom: `1px solid ${ui.color.border}` }}>{new Date(r.createdAt).toLocaleDateString(INTL[locale])}</td>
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
  const t = useT("events");
  useEffect(() => { onOpen(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!circles.length) {
    return <p style={{ color: ui.color.muted, fontSize: ui.text.xs, margin: 0 }}>{t("circlesLoading")}</p>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: sp(1), maxHeight: 240, overflowY: "auto", border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md, padding: sp(2) }}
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
