"use client";

import { useSide } from "@/lib/useAdminMode";
import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { useLocale, useT } from "@/i18n/useT";
import type { OtherApproval } from "@/server/pending";
import { LeaveText } from "@/components/LeaveText";
import { fill, num } from "@/lib/ui-format";
import { AppShell, Button, Input, Badge, EmptyState, Table, ui, sp, type Column } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";

// لوحة اعتماد المدير: كلّ اعتمادٍ معلَّق أيّاً كان نوعه (/api/approvals = مصدر عدّاد الرئيسيّة) — اعتماد/رفض.

interface Transition { approvalId: string; studentName: string; mainStageLabel: string; finalRank: string | null; restartAt: { surah: number; ayah: number } | null }
interface Graduation { approvalId: string; studentName: string }
type Other = OtherApproval;
/** نقطة البتّ لكلّ نوع. */
const DECIDE: Record<string, (id: string) => string> = {
  ABSENCE_EXCUSE: (id) => `/api/attendance/excuse/${id}/decision`,
  ATTENDANCE_UNLOCK: (id) => `/api/attendance/unlock/${id}/decision`,
  PLACEMENT_DECISION: (id) => `/api/placements/${id}/decision`,
  STAGE_TRANSITION: (id) => `/api/approvals/stage-transitions/${id}`,
  GRADUATION: (id) => `/api/approvals/graduations/${id}`,
};
const RANK: Record<string, string> = { EXCELLENT: "rankExcellent", PASS: "rankPass", FAIL: "rankFail" };

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const sectionTitle: React.CSSProperties = { fontSize: ui.text.lg, fontWeight: 700, marginTop: sp(6) };

function LeaveCell({ leave }: { leave: NonNullable<Other["leave"]> }) {
  const t = useT("leave");
  const locale = useLocale();
  return <span data-testid="leave-span"><LeaveText leave={leave} />{leave.days > 1 && <><br />{fill(t("days"), { n: num(leave.days, locale) })}</>}</span>;
}

export default function ApprovalsPage() {
  const tp = useT("pages");
  const { surahName } = useFormat();
  const tr = useT("approvals");
  const { me } = useMe();
  const { base, q: sideQ } = useSide();
  const tk = useT("adminHome");
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [graduations, setGraduations] = useState<Graduation[]>([]);
  const [others, setOthers] = useState<Other[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const t = await token();
      if (!t) { setStatus("unauth"); return; }
      const res = await fetch(`/api/approvals${sideQ}`, { headers: { authorization: `Bearer ${t}` } });
      if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
      if (!res.ok) { setStatus("error"); return; }
      const d = (await res.json()) as { transitions: Transition[]; graduations: Graduation[]; others: Other[] };
      setTransitions(d.transitions); setGraduations(d.graduations); setOthers(d.others);
      setStatus("ready");
    } catch { setStatus("error"); }
  }, [sideQ]);

  useEffect(() => { void load(); }, [load]);

  async function decide(kind: string, approvalId: string, decision: "APPROVED" | "REJECTED") {
    setMsg(null);
    const note = notes[approvalId]?.trim();
    if (decision === "REJECTED" && !note) { setMsg(tr("rejectNeedsReason")); return; }
    const t = await token();
    if (!t) { setStatus("unauth"); return; }
    const res = await fetch(DECIDE[kind](approvalId), {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ decision, note }),
    });
    if (res.ok) await load();
    else { const j = (await res.json()) as { error?: string }; setMsg(j.error ?? tr("decideFailed")); }
  }

  const noteCell = (approvalId: string) => (
    <Input placeholder={tr("rejectReasonPlaceholder")} value={notes[approvalId] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [approvalId]: e.target.value }))} style={{ minWidth: 150 }} />
  );
  const actionCell = (kind: string, approvalId: string) => !DECIDE[kind] ? "—" : (
    <div style={{ display: "flex", gap: sp(2), justifyContent: "flex-end", flexWrap: "wrap" }}>
      <Button size="sm" type="button" onClick={() => void decide(kind, approvalId, "APPROVED")}>{tr("approveBtn")}</Button>
      <Button variant="ghost" size="sm" type="button" onClick={() => void decide(kind, approvalId, "REJECTED")}>{tr("rejectBtn")}</Button>
    </div>
  );

  const tCols: Column<Transition>[] = [
    { key: "name", header: tr("colStudent"), cell: (it) => <strong>{it.studentName}</strong> },
    { key: "stage", header: tr("colStage"), cell: (it) => it.mainStageLabel },
    { key: "rank", header: tr("colRank"), cell: (it) => (it.finalRank ? tr(RANK[it.finalRank] ?? it.finalRank) : "—") },
    { key: "decision", header: tr("colDecision"), cell: (it) => (it.restartAt ? fill(tp("restartAt"), { p0: tr("decisionRestart"), p1: surahName(it.restartAt.surah), p2: tr("ayahWord"), p3: arNum(it.restartAt.ayah) }) : tr("decisionMove")) },
    { key: "note", header: tr("colRejectReason"), cell: (it) => noteCell(it.approvalId) },
    { key: "act", header: tr("colActions"), cell: (it) => actionCell("STAGE_TRANSITION", it.approvalId) },
  ];
  const gCols: Column<Graduation>[] = [
    { key: "name", header: tr("colStudent"), cell: (it) => <strong>{it.studentName}</strong> },
    { key: "status", header: tr("colStatus"), cell: () => <Badge tone="success">{tr("threeRoundsDone")}</Badge> },
    { key: "note", header: tr("colRejectReason"), cell: (it) => noteCell(it.approvalId) },
    { key: "act", header: tr("colActions"), cell: (it) => actionCell("GRADUATION", it.approvalId) },
  ];

  const oCols: Column<Other>[] = [
    { key: "kind", header: tr("colKind"), cell: (it) => tk(`ap${it.kind}`) },
    { key: "name", header: tr("colAbout"), cell: (it) => <strong>{it.name}</strong> },
    { key: "date", header: tr("colDate"), cell: (it) => (it.leave ? <LeaveCell leave={it.leave} /> : it.date ? arNum(it.date) : "—") },
    { key: "reason", header: tr("colReason"), cell: (it) => it.reason ?? "—" },
    { key: "note", header: tr("colRejectReason"), cell: (it) => noteCell(it.approvalId) },
    { key: "act", header: tr("colActions"), cell: (it) => actionCell(it.kind, it.approvalId) },
  ];

  if (status === "unauth")
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}>
        <p>{tr("needManagerLogin")}</p>
        <a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{tr("login")}</a>
      </main>
    );

  const pending = transitions.length + graduations.length + others.length;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={`${base}/approvals`}
      title={tr("title")} crumbs={[{ label: tr("crumbHome"), href: "/" }, { label: tr("crumbAdmin") }, { label: tr("crumbApprovals") }]}>

      {status === "loading" && <p style={{ color: ui.color.muted }}>{tr("loading")}</p>}
      {status === "error" && <p style={{ color: ui.color.danger }}>{tr("loadFailed")} <Button variant="ghost" size="sm" type="button" onClick={() => void load()}>{tr("retry")}</Button></p>}

      {status === "ready" && (
        <>
          {msg && <p style={{ color: ui.color.danger }}>{msg}</p>}
          {pending === 0 && <EmptyState title={tr("emptyTitle")} description={tr("emptyDescription")} />}

          {others.length > 0 && (
            <div data-testid="approvals-other" style={{ marginBottom: sp(6) }}>
              <h2 style={{ ...sectionTitle, marginTop: 0, marginBottom: sp(3) }}>{tr("otherSectionTitle")}</h2>
              <Table columns={oCols} rows={others} />
            </div>
          )}

          {(transitions.length > 0 || graduations.length > 0) && (
            <>
              <h2 style={{ ...sectionTitle, marginTop: 0 }}>{tr("stageSectionTitle")}</h2>
              <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: 2, marginBottom: sp(3) }}>{tr("stageSectionNote")}</p>
              {transitions.length > 0 && <Table columns={tCols} rows={transitions} />}
              {transitions.length === 0 && <p style={{ color: ui.color.muted }}>{tr("noPendingTransitions")}</p>}

              <h2 style={sectionTitle}>{tr("graduationSectionTitle")}</h2>
              <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: 2, marginBottom: sp(3) }}>{tr("graduationSectionNote")}</p>
              {graduations.length > 0 && <Table columns={gCols} rows={graduations} />}
              {graduations.length === 0 && <p style={{ color: ui.color.muted }}>{tr("noPendingGraduations")}</p>}
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
