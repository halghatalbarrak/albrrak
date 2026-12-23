"use client";

import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Button, Input, Badge, EmptyState, Table, ui, sp, type Column } from "@/components/ui";
import { arNum } from "@/lib/format";
import { surahName } from "@/lib/surah-names";
import { tApprovals as tr } from "@/i18n/ar/approvals";

// لوحة اعتماد المدير (الحكم ٧): اقتراحات انتقال المرحلة والتخرّج المعلَّقة — اعتماد/رفض.

interface Transition { approvalId: string; studentName: string; mainStageLabel: string; finalRank: string | null; restartAt: { surah: number; ayah: number } | null }
interface Graduation { approvalId: string; studentName: string }
const RANK: Record<string, string> = { EXCELLENT: tr("rankExcellent"), PASS: tr("rankPass"), FAIL: tr("rankFail") };

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const sectionTitle: React.CSSProperties = { fontSize: ui.text.lg, fontWeight: 700, marginTop: sp(6) };

export default function ApprovalsPage() {
  const { me } = useMe();
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [graduations, setGraduations] = useState<Graduation[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const t = await token();
      if (!t) { setStatus("unauth"); return; }
      const headers = { authorization: `Bearer ${t}` };
      const [rt, rg] = await Promise.all([
        fetch("/api/approvals/stage-transitions", { headers }),
        fetch("/api/approvals/graduations", { headers }),
      ]);
      if ([rt.status, rg.status].some((s) => s === 401 || s === 403)) { setStatus("unauth"); return; }
      if (!rt.ok || !rg.ok) { setStatus("error"); return; }
      setTransitions(((await rt.json()) as { items?: Transition[] }).items ?? []);
      setGraduations(((await rg.json()) as { items?: Graduation[] }).items ?? []);
      setStatus("ready");
    } catch { setStatus("error"); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function decide(base: string, approvalId: string, decision: "APPROVED" | "REJECTED") {
    setMsg(null);
    const note = notes[approvalId]?.trim();
    if (decision === "REJECTED" && !note) { setMsg(tr("rejectNeedsReason")); return; }
    const t = await token();
    if (!t) { setStatus("unauth"); return; }
    const res = await fetch(`${base}/${approvalId}`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ decision, note }),
    });
    if (res.ok) await load();
    else { const j = (await res.json()) as { error?: string }; setMsg(j.error ?? tr("decideFailed")); }
  }

  const noteCell = (approvalId: string) => (
    <Input placeholder={tr("rejectReasonPlaceholder")} value={notes[approvalId] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [approvalId]: e.target.value }))} style={{ minWidth: 150 }} />
  );
  const actionCell = (base: string, approvalId: string) => (
    <div style={{ display: "flex", gap: sp(2), justifyContent: "flex-end", flexWrap: "wrap" }}>
      <Button size="sm" type="button" onClick={() => void decide(base, approvalId, "APPROVED")}>{tr("approveBtn")}</Button>
      <Button variant="ghost" size="sm" type="button" onClick={() => void decide(base, approvalId, "REJECTED")}>{tr("rejectBtn")}</Button>
    </div>
  );

  const tCols: Column<Transition>[] = [
    { key: "name", header: tr("colStudent"), cell: (it) => <strong>{it.studentName}</strong> },
    { key: "stage", header: tr("colStage"), cell: (it) => it.mainStageLabel },
    { key: "rank", header: tr("colRank"), cell: (it) => (it.finalRank ? RANK[it.finalRank] ?? it.finalRank : "—") },
    { key: "decision", header: tr("colDecision"), cell: (it) => (it.restartAt ? `${tr("decisionRestart")} ${surahName(it.restartAt.surah)}، ${tr("ayahWord")} ${arNum(it.restartAt.ayah)}` : tr("decisionMove")) },
    { key: "note", header: tr("colRejectReason"), cell: (it) => noteCell(it.approvalId) },
    { key: "act", header: tr("colActions"), cell: (it) => actionCell("/api/approvals/stage-transitions", it.approvalId) },
  ];
  const gCols: Column<Graduation>[] = [
    { key: "name", header: tr("colStudent"), cell: (it) => <strong>{it.studentName}</strong> },
    { key: "status", header: tr("colStatus"), cell: () => <Badge tone="success">{tr("threeRoundsDone")}</Badge> },
    { key: "note", header: tr("colRejectReason"), cell: (it) => noteCell(it.approvalId) },
    { key: "act", header: tr("colActions"), cell: (it) => actionCell("/api/approvals/graduations", it.approvalId) },
  ];

  if (status === "unauth")
    return (
      <main dir="rtl" style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}>
        <p>{tr("needManagerLogin")}</p>
        <a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{tr("login")}</a>
      </main>
    );

  const pending = transitions.length + graduations.length;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/approvals"
      title={tr("title")} crumbs={[{ label: tr("crumbHome"), href: "/" }, { label: tr("crumbAdmin") }, { label: tr("crumbApprovals") }]}>

      {status === "loading" && <p style={{ color: ui.color.muted }}>{tr("loading")}</p>}
      {status === "error" && <p style={{ color: ui.color.danger }}>{tr("loadFailed")} <Button variant="ghost" size="sm" type="button" onClick={() => void load()}>{tr("retry")}</Button></p>}

      {status === "ready" && (
        <>
          {msg && <p style={{ color: ui.color.danger }}>{msg}</p>}
          {pending === 0 && <EmptyState title={tr("emptyTitle")} description={tr("emptyDescription")} />}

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
