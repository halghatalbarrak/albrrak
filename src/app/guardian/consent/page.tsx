"use client";

import type { Locale } from "@/lib/locale";
import { useFormat } from "@/i18n/useFormat";
import { Component, useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Card, Button, Field, Input, ui, sp } from "@/components/ui";
import { useMe } from "@/lib/useMe";
import type { GuardianChildrenResponse } from "@/server/guardian-page";
import { arNum } from "@/lib/format";
import { fill, HIJRI, INTL } from "@/lib/ui-format";
import { useT, useLocale } from "@/i18n/useT";

function Broken({ onRetry }: { onRetry: () => void }) {
  const tEv = useT("events");
  return (
    <div style={{ padding: "2rem", textAlign: "center", fontFamily: ui.font }}>
      <p style={{ fontSize: ui.text.xl, marginBottom: "1rem" }}>{tEv("errBoundaryTitle")}</p>
      <p style={{ color: ui.color.muted, marginBottom: "1.5rem" }}>{tEv("errBoundaryMsg")}</p>
      <button onClick={onRetry}
        style={{ cursor: "pointer", padding: "0.5rem 1.5rem", borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, fontFamily: ui.font }}>
        {tEv("errBoundaryRetry")}
      </button>
    </div>
  );
}

class ConsentErrorBoundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  render() {
    if (this.state.err) {
      return (
        <Broken onRetry={() => this.setState({ err: false })} />
      );
    }
    return this.props.children;
  }
}

interface ProgramItem {
  time: string;
  icon: string;
  titleAr: string;
}

interface EventDetail {
  eventMetaId: string;
  nameAr: string;
  place: string;
  departureAt: string;
  returnAt: string | null;
  meetingPoint: string | null;
  whatToBring: string | null;
  supervisorNames: string[];
  consentDeadline: string;
  consentText: string;
  pricePoints: number;
  program: ProgramItem[];
}

const TZ = "Asia/Riyadh";

function fmt(iso: string, locale: Locale) {
  return new Date(iso).toLocaleString(INTL[locale], { timeZone: TZ, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function fmtTime(iso: string, locale: Locale) {
  return new Date(iso).toLocaleString(INTL[locale], { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

function fmtHijri(iso: string, locale: Locale) {
  return new Date(iso).toLocaleDateString(HIJRI[locale], { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

function ConsentPageInner() {
  const locale = useLocale();
  const { comma } = useFormat();
  const tp = useT("pages");
  const tEv = useT("events");
  const tG = useT("guardian");
  const { me } = useMe();
  const params = useSearchParams();
  const eventMetaId = params.get("event") ?? "";
  const inviteToken = params.get("t") ?? "";

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [children, setChildren] = useState<GuardianChildrenResponse["children"] | null>(null);
  const [selectedStudent, setSelectedStudent] = useState("");
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [refunded, setRefunded] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const accessToken = await tok();
    if (!accessToken) { window.location.href = "/login"; return; }

    // إن وُجد رمز دعوة، تحقّق منه
    let resolvedEventId = eventMetaId;
    if (inviteToken) {
      const r = await fetch(`/api/events/invite?t=${encodeURIComponent(inviteToken)}`);
      if (!r.ok) { setErr(tEv("errInviteInvalid")); return; }
      const d = (await r.json()) as { eventMetaId: string };
      resolvedEventId = d.eventMetaId;
    }

    if (!resolvedEventId) { setErr(tEv("errEventIdRequired")); return; }

    // جلب قائمة الأحداث للحصول على التفاصيل
    const evRes = await fetch("/api/events", { headers: { authorization: `Bearer ${accessToken}` } });
    if (evRes.ok) {
      const evData = (await evRes.json()) as { events: EventDetail[] };
      const ev = evData.events.find((e) => e.eventMetaId === resolvedEventId);
      if (ev) setEvent(ev);
    }

    // جلب الأبناء
    const cRes = await fetch("/api/guardian/children", { headers: { authorization: `Bearer ${accessToken}` } });
    if (!cRes.ok) { setErr(tG("errLoad")); return; }
    const { children: kids } = (await cRes.json()) as GuardianChildrenResponse;
    setChildren(kids);
    if (kids.length === 1) setSelectedStudent(kids[0].studentId);
  }, [eventMetaId, inviteToken, tEv, tG]);

  useEffect(() => { void load(); }, [load]);

  // تعبئة رقم الطوارئ تلقائياً برقم جوال وليّ الأمر عند التحميل
  useEffect(() => {
    if (me?.phone && !emergencyPhone) setEmergencyPhone(me.phone);
  }, [me?.phone]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!selectedStudent) { setErr(tEv("errSelectStudent")); return; }
    if (decision === "APPROVED" && !emergencyPhone.trim()) { setErr(tEv("errEmergencyPhone")); return; }
    if (decision === "APPROVED" && event?.consentText && !acceptedTerms) { setErr(tEv("errTerms")); return; }

    const accessToken = await tok();
    if (!accessToken) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/events/consent", {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({
          eventMetaId: event?.eventMetaId,
          studentId: selectedStudent,
          decision,
          emergencyPhone: emergencyPhone.trim(),
          notes: notes.trim() || null,
          acceptedTerms,
        }),
      });
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        setErr(j.error ?? tEv("errConsent"));
        return;
      }
      setRefunded(((await res.json()) as { refundedPoints?: number }).refundedPoints ?? 0);
      setSuccess(true);
    } finally {
      setBusy(false);
    }
  }

  if (success) {
    return (
      <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
        activeHref="/guardian/events" title={tEv("successPageTitle")}>
        <Card style={{ textAlign: "center", padding: sp(8), borderColor: ui.color.success }}>
          <div style={{ fontSize: 48, marginBottom: sp(3) }}>✓</div>
          <h2 style={{ color: ui.color.success }}>
            {decision === "APPROVED" ? tEv("successApproved") : tEv("successRejected")}
          </h2>
          {refunded > 0 && <p>{fill(tEv("pointsReturned"), { n: arNum(refunded) })}</p>}
          <p style={{ color: ui.color.muted }}>{tEv("successThanks")}</p>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/guardian/events" title={tEv("consentPageTitle")}>

      {event && (
        <Card style={{ marginBottom: sp(4), borderColor: ui.color.primary }}>
          <h2 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 700 }}>{event.nameAr}</h2>
          <div style={{ marginTop: sp(3), display: "grid", gridTemplateColumns: "auto 1fr", gap: `${sp(1)} ${sp(4)}`, fontSize: ui.text.xs, color: ui.color.muted }}>
            <span style={{ fontWeight: 600 }}>{tEv("lblEventPlace")}</span><span>{event.place}</span>
            <span style={{ fontWeight: 600 }}>{tEv("lblDeparture")}</span>
            <span>
              {fmtHijri(event.departureAt, locale)}<br />
              <span style={{ color: ui.color.text }}>{fmt(event.departureAt, locale)}</span>
            </span>
            {event.returnAt && <><span style={{ fontWeight: 600 }}>{tEv("lblReturn")}</span><span>{fmtTime(event.returnAt, locale)}</span></>}
            {event.meetingPoint && <><span style={{ fontWeight: 600 }}>{tEv("lblMeetingPoint")}</span><span>{event.meetingPoint}</span></>}
            {event.whatToBring && <><span style={{ fontWeight: 600 }}>{tEv("lblWhatToBring")}</span><span>{event.whatToBring}</span></>}
            {(event.supervisorNames ?? []).length > 0 && <><span style={{ fontWeight: 600 }}>{tEv("lblSupervisors")}</span><span>{(event.supervisorNames ?? []).join(comma)}</span></>}
            <span style={{ fontWeight: 600 }}>{tEv("lblPrice")}</span><span>{event.pricePoints === 0 ? tEv("free") : fill(tp("pointsN"), { p0: event.pricePoints })}</span>
            <span style={{ fontWeight: 600 }}>{tEv("lblDeadline")}</span><span>{fmt(event.consentDeadline, locale)}</span>
          </div>
          {event.consentText && (
            <div style={{ marginTop: sp(3), padding: sp(3), background: ui.color.surface, borderRadius: ui.radius.md, fontSize: ui.text.xs, whiteSpace: "pre-wrap", color: ui.color.text }}>
              {event.consentText}
            </div>
          )}
          {(event.program ?? []).length > 0 && (
            <div style={{ marginTop: sp(3) }}>
              <h4 style={{ margin: `0 0 ${sp(2)} 0`, fontSize: ui.text.xs, fontWeight: 700, color: ui.color.text }}>{tEv("programHeading")}</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
                {(event.program ?? []).map((p, i) => (
                  <div key={i} style={{ display: "flex", gap: sp(2), fontSize: ui.text.xs }}>
                    <span style={{ fontWeight: 600, minWidth: 60, color: ui.color.muted }}>{p.time}</span>
                    <span>{p.icon}</span>
                    <span>{p.titleAr}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      <Card>
        <h3 style={{ marginTop: 0 }}>{tEv("consentFormHeading")}</h3>

        {children?.length === 0 && <p style={{ color: ui.color.muted }}>{tG("noChildren")}</p>}
        {children?.length === 1 && <p style={{ marginTop: 0 }}>{tEv("lblStudent")}: <strong>{children[0].name}</strong></p>}
        {children && children.length > 1 && (
          <Field label={tEv("lblStudent")}>
            <select aria-label={tEv("lblStudent")} value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)}
              style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", background: ui.color.surface }}>
              <option value="">{tEv("studentPlaceholder")}</option>
              {children.map((c) => <option key={c.studentId} value={c.studentId}>{c.name}</option>)}
            </select>
          </Field>
        )}

        <div style={{ display: "flex", gap: sp(2), marginBottom: sp(3) }}>
          <button
            onClick={() => setDecision("APPROVED")}
            style={{
              flex: 1, padding: sp(3), borderRadius: ui.radius.md, cursor: "pointer",
              border: `2px solid ${decision === "APPROVED" ? ui.color.success : ui.color.border}`,
              background: decision === "APPROVED" ? `${ui.color.success}22` : ui.color.surface,
              fontFamily: ui.font, fontSize: ui.text.base, fontWeight: 700, color: decision === "APPROVED" ? ui.color.success : ui.color.muted,
            }}>
            {tEv("btnApprove")}
          </button>
          <button
            onClick={() => setDecision("REJECTED")}
            style={{
              flex: 1, padding: sp(3), borderRadius: ui.radius.md, cursor: "pointer",
              border: `2px solid ${decision === "REJECTED" ? ui.color.danger : ui.color.border}`,
              background: decision === "REJECTED" ? `${ui.color.danger}22` : ui.color.surface,
              fontFamily: ui.font, fontSize: ui.text.base, fontWeight: 700, color: decision === "REJECTED" ? ui.color.danger : ui.color.muted,
            }}>
            {tEv("btnReject")}
          </button>
        </div>

        {decision === "APPROVED" && (
          <Field label={tEv("fieldEmergencyPhone")}>
            <Input type="tel" value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} placeholder="05xxxxxxxx" dir="ltr" />
          </Field>
        )}

        <Field label={tEv("fieldNotes")}>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
            rows={2} placeholder={tEv("notesPlaceholder")}
            style={{ fontFamily: ui.font, padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, width: "100%", resize: "vertical" }} />
        </Field>

        {decision === "APPROVED" && event?.consentText && (
          <label style={{ display: "flex", gap: sp(2), alignItems: "flex-start", cursor: "pointer", fontSize: ui.text.xs, marginTop: sp(2) }}>
            <input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} style={{ marginTop: 2 }} />
            <span>{tEv("termsLabel")}</span>
          </label>
        )}

        <Button onClick={() => void submit()} disabled={busy || !event || !children?.length} style={{ marginTop: sp(2), width: "100%" }}>
          {busy ? tEv("btnConfirming") : tEv("btnConfirm")}
        </Button>
        {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, marginTop: sp(1) }}>{err}</p>}
      </Card>
    </AppShell>
  );
}

export default function GuardianConsentPage() {
  return (
    <ConsentErrorBoundary>
      <Suspense>
        <ConsentPageInner />
      </Suspense>
    </ConsentErrorBoundary>
  );
}
