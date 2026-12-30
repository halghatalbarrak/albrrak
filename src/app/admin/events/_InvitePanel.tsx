"use client";

import { CallGuardian } from "@/components/CallGuardian";
import { inviteAccountMessage, invitePhoneMessage } from "@/i18n/ar/outgoing";
import { useEffect, useState, useCallback } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";

interface InviteChild { studentId: string; name: string; consentDecision: "APPROVED" | "REJECTED" | null }

interface PhoneRow {
  kind: "phone";
  phone: string;
  students: InviteChild[];
  invite: { token: string; sentAt: string | null; visitCount: number; resolvedUserId: string | null } | null;
}
interface AccountRow {
  kind: "account";
  guardianUserId: string;
  guardianName: string;
  guardianPhone: string | null;
  children: InviteChild[];
  invite: { token: string; sentAt: string | null; visitedAt: string | null } | null;
}
interface NoPhoneRow {
  kind: "nophone";
  students: Array<{ studentId: string; name: string }>;
}
type InviteRowV2 = PhoneRow | AccountRow | NoPhoneRow;

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

type PhoneStatus = "NOT_SENT" | "SENT" | "RESOLVED" | "APPROVED" | "REJECTED";
type AccountStatus = "NOT_SENT" | "SENT" | "VISITED" | "APPROVED" | "REJECTED";

function phoneRowStatus(row: PhoneRow): PhoneStatus {
  const hasApproved = row.students.some((c) => c.consentDecision === "APPROVED");
  const hasRejected = row.students.some((c) => c.consentDecision === "REJECTED");
  if (hasApproved) return "APPROVED";
  if (hasRejected && !hasApproved) return "REJECTED";
  if (row.invite?.resolvedUserId) return "RESOLVED";
  if (row.invite?.sentAt) return "SENT";
  return "NOT_SENT";
}

function accountRowStatus(row: AccountRow): AccountStatus {
  const hasApproved = row.children.some((c) => c.consentDecision === "APPROVED");
  const hasRejected = row.children.some((c) => c.consentDecision === "REJECTED");
  if (hasApproved) return "APPROVED";
  if (hasRejected && !hasApproved) return "REJECTED";
  if (row.invite?.visitedAt) return "VISITED";
  if (row.invite?.sentAt) return "SENT";
  return "NOT_SENT";
}

const STATUS_COLOR: Record<string, string> = {
  NOT_SENT: ui.color.muted,
  SENT: ui.color.primary,
  VISITED: ui.color.warning,
  RESOLVED: ui.color.warning,
  APPROVED: ui.color.success,
  REJECTED: ui.color.danger,
};

interface Props { eventMetaId: string; eventNameAr: string }

export function InvitePanel({ eventMetaId, eventNameAr }: Props) {
  const t = useT("events");
  const [rows, setRows] = useState<InviteRowV2[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msgTpl, setMsgTpl] = useState(inviteAccountMessage);
  const [phoneMsgTpl, setPhoneMsgTpl] = useState(invitePhoneMessage);
  const [copied, setCopied] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    const tk = await tok();
    if (!tk) return;
    const res = await fetch(`/api/events/admin?eventMetaId=${eventMetaId}&invites=1`, {
      headers: { authorization: `Bearer ${tk}` },
    });
    if (!res.ok) { setErr(t("invitesLoading")); return; }
    const d = (await res.json()) as { rows: InviteRowV2[] };
    setRows(d.rows);
  }, [eventMetaId, t]);

  useEffect(() => { void fetchRows(); }, [fetchRows]);

  async function getAccountToken(guardianUserId: string): Promise<string | null> {
    const tk = await tok();
    if (!tk) return null;
    const r = await fetch("/api/events/invite", {
      method: "POST",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ guardianUserId, eventMetaId }),
    });
    if (!r.ok) { setErr(t("inviteErrGenerate")); return null; }
    return ((await r.json()) as { token: string }).token;
  }

  async function getPhoneToken(phone: string): Promise<string | null> {
    const tk = await tok();
    if (!tk) return null;
    const r = await fetch("/api/events/phone-invite", {
      method: "POST",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ phone, eventMetaId }),
    });
    if (!r.ok) { setErr(t("inviteErrGenerate")); return null; }
    return ((await r.json()) as { token: string }).token;
  }

  async function markAccountSent(token: string) {
    const tk = await tok();
    if (!tk) return;
    await fetch("/api/events/invite", {
      method: "PATCH",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  }

  async function markPhoneSent(token: string) {
    const tk = await tok();
    if (!tk) return;
    await fetch("/api/events/phone-invite", {
      method: "PATCH",
      headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  }

  function buildInviteLink(token: string) {
    return `${window.location.origin}/invite/${token}`;
  }

  function buildAccountLink(token: string) {
    return `${window.location.origin}/guardian/consent?t=${token}`;
  }

  function buildPhoneMsg(childNames: string, link: string) {
    return phoneMsgTpl
      .replace("{الفعالية}", eventNameAr)
      .replace("{الطالب}", childNames)
      .replace("{الرابط}", link);
  }

  function buildAccountMsg(guardianName: string, childNames: string, link: string) {
    return msgTpl
      .replace("{الولي}", guardianName)
      .replace("{الفعالية}", eventNameAr)
      .replace("{الطالب}", childNames)
      .replace("{الرابط}", link);
  }

  async function handlePhoneWhatsapp(row: PhoneRow) {
    const token = row.invite?.token ?? await getPhoneToken(row.phone);
    if (!token) return;
    const link = buildInviteLink(token);
    await markPhoneSent(token);
    const phone = row.phone.replace("+", "");
    const childNames = row.students.map((c) => c.name).join("، ");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(buildPhoneMsg(childNames, link))}`, "_blank");
    await fetchRows();
  }

  async function handlePhoneCopy(row: PhoneRow) {
    const token = row.invite?.token ?? await getPhoneToken(row.phone);
    if (!token) return;
    const link = buildInviteLink(token);
    await markPhoneSent(token);
    await navigator.clipboard.writeText(link);
    setCopied(row.phone);
    setTimeout(() => setCopied(null), 2000);
    await fetchRows();
  }

  async function handleAccountWhatsapp(row: AccountRow) {
    if (!row.guardianPhone) return;
    const token = row.invite?.token ?? await getAccountToken(row.guardianUserId);
    if (!token) return;
    const link = buildAccountLink(token);
    await markAccountSent(token);
    const phone = row.guardianPhone.replace("+", "");
    const childNames = row.children.map((c) => c.name).join("، ");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(buildAccountMsg(row.guardianName, childNames, link))}`, "_blank");
    await fetchRows();
  }

  async function handleAccountCopy(row: AccountRow) {
    const token = row.invite?.token ?? await getAccountToken(row.guardianUserId);
    if (!token) return;
    const link = buildAccountLink(token);
    await markAccountSent(token);
    await navigator.clipboard.writeText(link);
    setCopied(row.guardianUserId);
    setTimeout(() => setCopied(null), 2000);
    await fetchRows();
  }

  async function handleAccountRemind(row: AccountRow) {
    if (!row.invite?.token || !row.guardianPhone) return;
    const link = buildAccountLink(row.invite.token);
    await markAccountSent(row.invite.token);
    const phone = row.guardianPhone.replace("+", "");
    const childNames = row.children.map((c) => c.name).join("، ");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(buildAccountMsg(row.guardianName, childNames, link))}`, "_blank");
    await fetchRows();
  }

  if (err) return <p style={{ color: ui.color.danger, fontSize: ui.text.xs, marginTop: sp(2) }}>{err}</p>;
  if (!rows) return <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: sp(2) }}>{t("invitesLoading")}</p>;

  const phoneRows = rows.filter((r): r is PhoneRow => r.kind === "phone");
  const accountRows = rows.filter((r): r is AccountRow => r.kind === "account");
  const noPhoneRows = rows.filter((r): r is NoPhoneRow => r.kind === "nophone");
  const hasRows = phoneRows.length + accountRows.length > 0;

  if (!hasRows && !noPhoneRows.length) {
    return <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: sp(2) }}>{t("invitesEmpty")}</p>;
  }

  const colStyle = (w?: string): React.CSSProperties => ({
    padding: `${sp(2)} ${sp(3)}`,
    textAlign: "right",
    borderBottom: `1px solid ${ui.color.border}`,
    fontSize: ui.text.xs,
    verticalAlign: "top",
    ...(w ? { width: w } : {}),
  });

  const SectionHeader = ({ title }: { title: string }) => (
    <div style={{ fontSize: ui.text.xs, fontWeight: 700, color: ui.color.muted, padding: `${sp(3)} 0 ${sp(1)}` }}>
      {title}
    </div>
  );

  return (
    <div style={{ marginTop: sp(3) }}>
      {/* ── قسم الجوال (بلا حساب) ── */}
      {phoneRows.length > 0 && (
        <>
          <SectionHeader title={t("inviteSectionPhone")} />
          <div style={{ marginBottom: sp(2) }}>
            <label style={{ display: "block", fontSize: ui.text.xs, color: ui.color.muted, marginBottom: sp(1) }}>
              {t("invitesMsgTemplate")}
            </label>
            <textarea lang="ar" dir="rtl"
              value={phoneMsgTpl}
              onChange={(e) => setPhoneMsgTpl(e.target.value)}
              rows={2}
              style={{
                fontFamily: ui.font, fontSize: ui.text.xs, padding: sp(2),
                borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`,
                width: "100%", resize: "vertical", background: ui.color.surface,
              }}
            />
          </div>
          <div style={{ overflowX: "auto", marginBottom: sp(4) }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
              <thead>
                <tr style={{ background: ui.color.surface }}>
                  {[t("inviteColGuardian"), t("inviteColChildren"), t("inviteColStatus"), t("inviteColActions")].map((h) => (
                    <th key={h} style={{ ...colStyle(), fontWeight: 700, borderBottom: `2px solid ${ui.color.border}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {phoneRows.map((row) => {
                  const status = phoneRowStatus(row);
                  const copiedKey = row.phone;
                  return (
                    <tr key={row.phone}>
                      <td style={colStyle("20%")}>
                        <div style={{ color: ui.color.muted, direction: "ltr" }}>{row.phone}</div>
                        {row.invite?.visitCount
                          ? <div style={{ color: ui.color.muted, fontSize: "0.8em" }}>{t("invitePhoneResolved")} ({row.invite.visitCount}×)</div>
                          : null}
                      </td>
                      <td style={colStyle("30%")}>
                        {row.students.map((c) => (
                          <div key={c.studentId} style={{ marginBottom: 2 }}>
                            {c.name}
                            {c.consentDecision && (
                              <span style={{ marginRight: 4, fontSize: "0.8em", color: c.consentDecision === "APPROVED" ? ui.color.success : ui.color.danger }}>
                                {c.consentDecision === "APPROVED" ? "✓" : "✗"}
                              </span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td style={colStyle("12%")}>
                        <span style={{ color: STATUS_COLOR[status] ?? ui.color.muted, fontWeight: 600 }}>
                          {status === "RESOLVED" ? t("invitePhoneResolved") : status === "NOT_SENT" ? t("inviteStatusNotSent") : status === "SENT" ? t("inviteStatusSent") : status === "APPROVED" ? t("inviteStatusApproved") : t("inviteStatusRejected")}
                        </span>
                      </td>
                      <td style={colStyle()}>
                        <div style={{ display: "flex", gap: sp(1), flexWrap: "wrap" }}>
                          <Button size="sm" variant="primary" onClick={() => void handlePhoneWhatsapp(row)}>
                            {t("inviteBtnWhatsapp")}
                          </Button>
                          <CallGuardian guardians={[{ name: "", phone: row.phone }]} about={row.students.map((x) => x.name).join(" · ")} />
                          <Button size="sm" variant="ghost" onClick={() => void handlePhoneCopy(row)}>
                            {copied === copiedKey ? t("inviteCopied") : t("inviteBtnCopy")}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── قسم الحسابات الموجودة ── */}
      {accountRows.length > 0 && (
        <>
          <SectionHeader title={t("inviteSectionAccount")} />
          <div style={{ marginBottom: sp(2) }}>
            <label style={{ display: "block", fontSize: ui.text.xs, color: ui.color.muted, marginBottom: sp(1) }}>
              {t("invitesMsgTemplate")}
            </label>
            <textarea lang="ar" dir="rtl"
              value={msgTpl}
              onChange={(e) => setMsgTpl(e.target.value)}
              rows={2}
              style={{
                fontFamily: ui.font, fontSize: ui.text.xs, padding: sp(2),
                borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`,
                width: "100%", resize: "vertical", background: ui.color.surface,
              }}
            />
          </div>
          <div style={{ overflowX: "auto", marginBottom: sp(4) }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
              <thead>
                <tr style={{ background: ui.color.surface }}>
                  {[t("inviteColGuardian"), t("inviteColChildren"), t("inviteColStatus"), t("inviteColActions")].map((h) => (
                    <th key={h} style={{ ...colStyle(), fontWeight: 700, borderBottom: `2px solid ${ui.color.border}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {accountRows.map((row) => {
                  const status = accountRowStatus(row);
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
                              {t("inviteNoPhone")}
                              {row.children[0] && (
                                <a
                                  href={`/admin/students?search=${encodeURIComponent(row.children[0].name)}`}
                                  style={{ color: ui.color.primary, fontSize: "0.75em" }}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {t("inviteStudentFile")}
                                </a>
                              )}
                            </div>
                          )}
                      </td>
                      <td style={colStyle("30%")}>
                        {row.children.map((c) => (
                          <div key={c.studentId} style={{ marginBottom: 2 }}>
                            {c.name}
                            {c.consentDecision && (
                              <span style={{ marginRight: 4, fontSize: "0.8em", color: c.consentDecision === "APPROVED" ? ui.color.success : ui.color.danger }}>
                                {c.consentDecision === "APPROVED" ? "✓" : "✗"}
                              </span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td style={colStyle("12%")}>
                        <span style={{ color: STATUS_COLOR[status] ?? ui.color.muted, fontWeight: 600 }}>
                          {status === "NOT_SENT" ? t("inviteStatusNotSent") : status === "SENT" ? t("inviteStatusSent") : status === "VISITED" ? t("inviteStatusVisited") : status === "APPROVED" ? t("inviteStatusApproved") : t("inviteStatusRejected")}
                        </span>
                      </td>
                      <td style={colStyle()}>
                        <div style={{ display: "flex", gap: sp(1), flexWrap: "wrap" }}>
                          {hasPhone && (
                            <Button size="sm" variant="primary" onClick={() => void handleAccountWhatsapp(row)}>
                              {t("inviteBtnWhatsapp")}
                            </Button>
                          )}
                          {hasPhone && <CallGuardian guardians={[{ name: row.guardianName, phone: row.guardianPhone }]} />}
                          <Button size="sm" variant="ghost" onClick={() => void handleAccountCopy(row)}>
                            {copied === row.guardianUserId ? t("inviteCopied") : t("inviteBtnCopy")}
                          </Button>
                          {canRemind && hasPhone && (
                            <Button size="sm" variant="ghost" onClick={() => void handleAccountRemind(row)}>
                              {t("inviteBtnRemind")}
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
        </>
      )}

      {/* ── قسم بلا جوال ── */}
      {noPhoneRows.length > 0 && (
        <>
          <SectionHeader title={t("inviteSectionNoPhone")} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: sp(2) }}>
            {noPhoneRows.flatMap((r) => r.students).map((s) => (
              <a
                key={s.studentId}
                href={`/admin/students?search=${encodeURIComponent(s.name)}`}
                style={{ color: ui.color.primary, fontSize: ui.text.xs }}
                target="_blank"
                rel="noopener noreferrer"
              >
                {s.name} {t("inviteStudentFile")}
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
