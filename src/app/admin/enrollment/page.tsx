"use client";

import { INTL } from "@/lib/ui-format";
import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Card, Button, Select, Badge, EmptyState, Modal, Table, ui, sp, type Column } from "@/components/ui";
import { useT, useLocale } from "@/i18n/useT";

// شاشة الإسناد: المدير يسند الطالب المقبول إلى حلقة، أو ينقله (بسجلٍّ تاريخي).

interface StudentRow { id: string; name: string; state: string; circle: string | null }
interface CircleRow { id: string; nameAr: string; programKey: string | null }
interface ProgramRow { id: string; key: string; nameAr: string }
interface HistoryRow { id: string; circleNameAr: string; startedAt: string; endedAt: string | null }

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function EnrollmentPage() {
  const locale = useLocale();
  const td = useDataText();
  const tr = useT("enrollment");
  const { me } = useMe();
  const [students, setStudents] = useState<StudentRow[] | null>(null);
  const [circles, setCircles] = useState<CircleRow[]>([]);
  const [programs, setPrograms] = useState<ProgramRow[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [pickProgram, setPickProgram] = useState<Record<string, string>>({});
  const [historyFor, setHistoryFor] = useState<StudentRow | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t = await token();
    if (!t) { setErr(tr("needLogin")); return; }
    const auth = { authorization: `Bearer ${t}` };
    const [rs, rc] = await Promise.all([
      fetch("/api/admin/students?mode=circles", { headers: auth }),
      fetch("/api/admin/circles", { headers: auth }),
    ]);
    if (rs.ok) setStudents(((await rs.json()) as { students?: StudentRow[] }).students ?? []);
    if (rc.ok) {
      const cd = (await rc.json()) as { circles?: CircleRow[]; programs?: ProgramRow[] };
      setCircles(cd.circles ?? []);
      setPrograms(cd.programs ?? []);
    }
  }, [tr]);

  useEffect(() => { void load(); }, [load]);

  async function assign(studentId: string) {
    setMsg(null); setErr(null);
    const circleId = pick[studentId];
    if (!circleId) { setErr(tr("pickCircleFirst")); return; }
    const t = await token();
    if (!t) return;
    const res = await fetch(`/api/students/${studentId}/enroll`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ circleId, programId: pickProgram[studentId] || undefined }),
    });
    if (res.ok) { setMsg(tr("assignDone")); await load(); }
    else { const j = (await res.json()) as { error?: string }; setErr(j.error ?? tr("assignFailed")); }
  }

  async function showHistory(s: StudentRow) {
    setHistoryFor(s); setHistory(null);
    const t = await token();
    if (!t) return;
    const res = await fetch(`/api/students/${s.id}/enroll`, { headers: { authorization: `Bearer ${t}` } });
    if (res.ok) setHistory(((await res.json()) as { history?: HistoryRow[] }).history ?? []);
    else setHistory([]);
  }

  const unassigned = students?.filter((s) => !s.circle).length ?? 0;

  const cols: Column<StudentRow>[] = [
    { key: "name", header: tr("colName"), cell: (s) => <strong>{s.name}</strong> },
    { key: "circle", header: tr("colCurrentCircle"), cell: (s) => (s.circle ? s.circle : <Badge tone="bronze">{tr("noCircle")}</Badge>) },
    {
      key: "assign", header: tr("colAssign"), cell: (s) => (
        <div style={{ display: "flex", gap: sp(2), alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Select value={pick[s.id] ?? ""} onChange={(e) => setPick((p) => ({ ...p, [s.id]: e.target.value }))} style={{ width: "auto", minWidth: 150 }}>
            <option value="">{tr("selectCircle")}</option>
            {circles.map((c) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
          </Select>
          <Select value={pickProgram[s.id] ?? ""} onChange={(e) => setPickProgram((p) => ({ ...p, [s.id]: e.target.value }))} style={{ width: "auto", minWidth: 150 }}>
            <option value="">{tr("programDefault")}</option>
            {programs.map((pr) => <option key={pr.id} value={pr.id}>{td(pr.nameAr)}</option>)}
          </Select>
          <Button size="sm" type="button" onClick={() => void assign(s.id)}>{s.circle ? tr("move") : tr("assign")}</Button>
        </div>
      ),
    },
    { key: "hist", header: tr("colHistory"), cell: (s) => <Button variant="ghost" size="sm" type="button" onClick={() => void showHistory(s)}>{tr("viewBtn")}</Button> },
  ];

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/enrollment"
      title={tr("title")} crumbs={[{ label: tr("crumbHome"), href: "/" }, { label: tr("crumbAdmin") }, { label: tr("crumbEnrollment") }]}>
      {msg && <p style={{ color: ui.color.success, fontSize: ui.text.xs }}>{msg}</p>}
      {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs }}>{err}</p>}

      {students && students.length === 0 && <EmptyState title={tr("emptyTitle")} description={tr("emptyDescription")} />}

      {students && students.length > 0 && (
        <>
          {unassigned > 0 && (
            <Card style={{ marginBottom: sp(4), borderInlineStart: `4px solid ${ui.color.bronze}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: sp(3), flexWrap: "wrap" }}>
              <span><strong>{unassigned}</strong> {tr("unassignedNote")}</span>
              <Badge tone="bronze">{tr("pendingAssignment")}</Badge>
            </Card>
          )}
          <Table columns={cols} rows={students} />
        </>
      )}

      <Modal open={historyFor !== null} onClose={() => setHistoryFor(null)} title={`${tr("historyTitlePrefix")}${historyFor?.name ?? ""}`}>
        {history === null ? <p style={{ color: ui.color.muted, margin: 0 }}>{tr("loading")}</p>
          : history.length === 0 ? <p style={{ color: ui.color.muted, margin: 0 }}>{tr("noHistory")}</p>
          : (
            <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: ui.text.base }}>
              {history.map((h) => (
                <li key={h.id} style={{ marginBottom: sp(1) }}>
                  {h.circleNameAr} — {tr("from")} {new Date(h.startedAt).toLocaleDateString(INTL[locale])}
                  {h.endedAt ? ` ${tr("to")} ${new Date(h.endedAt).toLocaleDateString(INTL[locale])}` : ` ${tr("activeParen")}`}
                </li>
              ))}
            </ul>
          )}
      </Modal>
    </AppShell>
  );
}
