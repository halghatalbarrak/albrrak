"use client";

import { useEffect, useState, useCallback } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, ui, sp } from "@/components/ui";
import { eventsAr as t } from "@/i18n/ar/events";

interface InviteChild { studentId: string; name: string; consentDecision: "APPROVED" | "REJECTED" | null }
interface InviteRow {
  guardianUserId: string;
  guardianName: string;
  guardianPhone: string | null;
  children: InviteChild[];
  invite: { token: string; sentAt: string | null; visitedAt: string | null } | null;
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

function inviteStatus(row: InviteRow): "NOT_SENT" | "SENT" | "VISITED" | "APPROVED" | "REJECTED" {
  const hasApproved = row.children.some((c) => c.consentDecision === "APPROVED");
  const hasRejected = row.children.some((c) => c.consentDecision === "REJECTED");
  if (hasApproved) return "APPROVED";
  if (hasRejected && !hasApproved) return "REJECTED";
  if (row.invite?.visitedAt) return "VISITED";
  if (row.invite?.sentAt) return "SENT";
  return "NOT_SENT";
}

const STATUS_LABEL: Record<ReturnType<typeof inviteStatus>, string> = {
  NOT_SENT: t.inviteStatusNotSent,
  SENT: t.inviteStatusSent,
  VISITED: t.inviteStatusVisited,
  APPROVED: t.inviteStatusApproved,
  REJECTED: t.inviteStatusRejected,
};

const STATUS_COLOR: Record<ReturnType<typeof inviteStatus>, string> = {
  NOT_SENT: ui.color.muted,
  SENT: ui.color.primary,
  VISITED: "#b45309",
  APPROVED: ui.color.success,
  REJECTED: ui.color.danger,
};

interface Props { eventMetaId: string; eventNameAr: string }

export function InvitePanel({ eventMetaId, eventNameAr }: Props) {
  const [rows, setRows] = useState<InviteRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msgTpl, setMsgTpl] = useState(t.invitesMsgDefault);
  const [copied, setCopied] = useState<string | null>(null); // guardianUserId

  const fetchRows = useCallback(async () => {
    const tk = await tok();
    if (!tk) return;
    const res = await fetch(`/api/events/admin?eventMetaId=${eventMetaId}&invites=1`, {
      headers: { authorization: `Bearer ${tk}` },
    });
    if (!res.ok) { setErr(t.invitesLoading); return; }
    const d = (await res.json()) as { rows: InviteRow[] };
    setRows(d.rows);
  }, [eventMetaId]);

  useEffect(() => { void fetchRows(); }, [fetchRows]);

  async function getToken(guardianUserId: string): Promise<string | null> {
    const tk = await tok();
    if (!tk) return null;
    const r = await fetch("/api/events/invite", {
      method: "POST",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ guardianUserId, eventMetaId }),
    });
    if (!r.ok) { setErr(t.inviteErrGenerate); return null; }
    const d = (await r.json()) as { token: string };
    return d.token;
  }

  async function markSent(token: string): Promise<void> {
    const tk = await tok();
    if (!tk) return;
    await fetch("/api/events/invite", {
      method: "PATCH",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  }

  function buildLink(token: string) {
    return `${window.location.origin}/guardian/consent?t=${token}`;
  }

  function buildMsg(row: InviteRow, link: string) {
    const childNames = row.children.map((c) => c.name).join("، ");
    return msgTpl
      .replace("{الولي}", row.guardianName)
      .replace("{الفعالية}", eventNameAr)
      .replace("{الطالب}", childNames)
      .replace("{الرابط}", link);
  }

  async function handleWhatsapp(row: InviteRow) {
    if (!row.guardianPhone) return;
    const token = row.invite?.token ?? await getToken(row.guardianUserId);
    if (!token) return;
    const link = buildLink(token);
    await markSent(token);
    const phone = row.guardianPhone.replace("+", "");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(buildMsg(row, link))}`, "_blank");
    await fetchRows();
  }

  async function handleCopy(row: InviteRow) {
    const token = row.invite?.token ?? await getToken(row.guardianUserId);
    if (!token) return;
    const link = buildLink(token);
    await markSent(token);
    await navigator.clipboard.writeText(link);
    setCopied(row.guardianUserId);
    setTimeout(() => setCopied(null), 2000);
    await fetchRows();
  }

  async function handleRemind(row: InviteRow) {
    if (!row.invite?.token || !row.guardianPhone) return;
    const link = buildLink(row.invite.token);
    await markSent(row.invite.token);
    const phone = row.guardianPhone.replace("+", "");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(buildMsg(row, link))}`, "_blank");
    await fetchRows();
  }

  if (err) return <p style={{ color: ui.color.danger, fontSize: ui.text.xs, marginTop: sp(2) }}>{err}</p>;
  if (!rows) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: sp(2) }}>{t.invitesLoading}</p>;
  if (!rows.length) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: sp(2) }}>{t.invitesEmpty}</p>;

  const colStyle = (w?: string): React.CSSProperties => ({
    padding: `${sp(2)} ${sp(3)}`,
    textAlign: "right",
    borderBottom: `1px solid ${ui.color.border}`,
    fontSize: ui.text.xs,
    verticalAlign: "top",
    ...(w ? { width: w } : {}),
  });

  return (
    <div style={{ marginTop: sp(3) }}>
      {/* نصّ رسالة واتساب قابل للتعديل */}
      <div style={{ marginBottom: sp(3) }}>
        <label style={{ display: "block", fontSize: ui.text.xs, color: ui.color.muted, marginBottom: sp(1) }}>
          {t.invitesMsgTemplate}
        </label>
        <textarea
          value={msgTpl}
          onChange={(e) => setMsgTpl(e.target.value)}
          rows={3}
          style={{
            fontFamily: ui.font, fontSize: ui.text.xs, padding: sp(2),
            borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`,
            width: "100%", resize: "vertical", background: ui.color.surface,
          }}
        />
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
          <thead>
            <tr style={{ background: ui.color.surface }}>
              {[t.inviteColGuardian, t.inviteColChildren, t.inviteColStatus, t.inviteColActions].map((h) => (
                <th key={h} style={{ ...colStyle(), fontWeight: 700, borderBottom: `2px solid ${ui.color.border}` }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const status = inviteStatus(row);
              const hasPhone = !!row.guardianPhone;
              const canRemind = status === "SENT" || status === "VISITED";
              return (
                <tr key={row.guardianUserId}>
                  <td style={colStyle("20%")}>
                    <div style={{ fontWeight: 600 }}>{row.guardianName}</div>
                    {hasPhone
                      ? <div style={{ color: ui.color.muted, direction: "ltr", marginTop: 2 }}>{row.guardianPhone}</div>
                      : (
                        <div style={{ color: ui.color.danger, marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}>
                          ⚠ {t.inviteNoPhone}
                          {row.children[0] && (
                            <a
                              href={`/admin/students?search=${encodeURIComponent(row.children[0].name)}`}
                              style={{ color: ui.color.primary, fontSize: "0.75em" }}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {t.inviteStudentFile}
                            </a>
                          )}
                        </div>
                      )
                    }
                  </td>
                  <td style={colStyle("25%")}>
                    {row.children.map((c) => (
                      <div key={c.studentId} style={{ marginBottom: 2 }}>
                        {c.name}
                        {c.consentDecision && (
                          <span style={{
                            marginRight: 4, fontSize: "0.8em",
                            color: c.consentDecision === "APPROVED" ? ui.color.success : ui.color.danger,
                          }}>
                            {c.consentDecision === "APPROVED" ? "✓" : "✗"}
                          </span>
                        )}
                      </div>
                    ))}
                  </td>
                  <td style={colStyle("12%")}>
                    <span style={{ color: STATUS_COLOR[status], fontWeight: 600 }}>
                      {STATUS_LABEL[status]}
                    </span>
                  </td>
                  <td style={colStyle()}>
                    <div style={{ display: "flex", gap: sp(1), flexWrap: "wrap" }}>
                      {hasPhone && (
                        <Button size="sm" variant="primary" onClick={() => void handleWhatsapp(row)}>
                          {t.inviteBtnWhatsapp}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => void handleCopy(row)}>
                        {copied === row.guardianUserId ? t.inviteCopied : t.inviteBtnCopy}
                      </Button>
                      {canRemind && hasPhone && (
                        <Button size="sm" variant="ghost" onClick={() => void handleRemind(row)}>
                          {t.inviteBtnRemind}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
