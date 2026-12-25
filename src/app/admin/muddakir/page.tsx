"use client";

import { Arrow } from "@/components/ui/Arrow";
import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { KhatmLine } from "@/components/Khatm";
import { useMe } from "@/lib/useMe";
import { AppShell, Card, Button, Select, Table, EmptyState, ui, sp, type Column } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMuddakirText } from "@/i18n/useMuddakirText";
import { EnrollSearch } from "./EnrollSearch";
import { PositionDialog } from "./PositionDialog";
import { newDraft, PositionEditor, PositionSummary, resolveDraft, useMushafMap, type PositionDraft } from "./PositionEditor";

// شاشة إدارة المُدَّكِر (المرحلة ٣): المدير (SUPER_ADMIN/CIRCLE_MANAGER) يُلحق ويُسند؛ المشرف
// (ARIF) يرى حفّاظه للقراءة فقط. كل نصٍّ من قاموس i18n/ar/muddakir. الصلاحيّة مفروضةٌ في الخادم.

interface Hafiz {
  studentId: string;
  name: string;
  stage: number;
  supervisorId: string | null;
  supervisorName: string | null;
  deliveryMode: "IN_PERSON" | "REMOTE";
  track: number;
  mode: "ACTIVE" | "REVIEW_ONLY";
  tilawaEnabled: boolean;
}
interface Supervisor { id: string; name: string; load: number; max: number; full: boolean }
interface Payload { canManage: boolean; hafiz: Hafiz[]; supervisors: Supervisor[] }

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const deliveryKey = (m: "IN_PERSON" | "REMOTE") => (m === "REMOTE" ? "deliveryRemote" : "deliveryInPerson");
const sectionTitle: React.CSSProperties = { fontSize: ui.text.base, fontWeight: 700, margin: `${sp(4)} 0 ${sp(2)}` };

export default function MuddakirAdminPage() {
  const tMuddakir = useT("muddakir");
  const { stageLabel, supervisorLoadLabel } = useMuddakirText();
  const { me } = useMe();
  const [data, setData] = useState<Payload | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error" | "unauth">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [enrollId, setEnrollId] = useState("");
  const [enrollDelivery, setEnrollDelivery] = useState<"IN_PERSON" | "REMOTE">("IN_PERSON");
  const [enrollTrack, setEnrollTrack] = useState<1 | 2 | 3>(1);
  const [enrollSupervisorId, setEnrollSupervisorId] = useState("");
  const [transferingId, setTransferingId] = useState<string | null>(null);
  const [transferSupId, setTransferSupId] = useState("");
  const [enrollKnown, setEnrollKnown] = useState(false);
  const [enrollDraft, setEnrollDraft] = useState<PositionDraft>(() => newDraft());
  const enrollMap = useMushafMap(enrollKnown);
  const enrollChoice = enrollMap.map ? resolveDraft(enrollMap.map, enrollDraft) : null;
  const [positionOf, setPositionOf] = useState<Hafiz | null>(null);

  // قراءة بيانات الإلحاق المسبقة من URL (من زرّ «فتح نموذج الإلحاق» في صفحة الطلبات).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("prefill_studentId");
    const t = params.get("prefill_track");
    const s = params.get("prefill_supervisorId");
    if (id) setEnrollId(id);
    if (t && ["1", "2", "3"].includes(t)) setEnrollTrack(Number(t) as 1 | 2 | 3);
    if (s) setEnrollSupervisorId(s);
  }, []);

  const load = useCallback(async () => {
    setStatus("loading"); setMsg(null);
    try {
      const t = await token();
      if (!t) { setStatus("unauth"); return; }
      const res = await fetch("/api/muddakir", { headers: { authorization: `Bearer ${t}` } });
      if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
      if (!res.ok) { setStatus("error"); return; }
      setData((await res.json()) as Payload);
      setStatus("ready");
    } catch { setStatus("error"); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function post(body: Record<string, unknown>, okMsg: string, url = "/api/muddakir"): Promise<boolean> {
    setMsg(null);
    const t = await token();
    if (!t) { setStatus("unauth"); return false; }
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify(body),
    });
    if (res.ok) { setMsg(okMsg); await load(); }
    else { const j = (await res.json()) as { error?: string }; setMsg(j.error ?? tMuddakir("genericError")); }
    return res.ok;
  }

  const canManage = data?.canManage ?? false;

  if (status === "unauth")
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}>
        <p>{tMuddakir("needLogin")}</p>
        <a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{tMuddakir("login")}</a>
      </main>
    );

  // manager columns: stage, supervisor (lazy-loaded, full=disabled except current), meeting mode.
  const manageColumns: Column<Hafiz>[] = [
    { key: "name", header: tMuddakir("colHafiz"), cell: (h) => <div style={{ minWidth: 180 }}><strong>{h.name}</strong><KhatmLine studentId={h.studentId} /></div> },
    { key: "stage", header: tMuddakir("colStage"), cell: (h) => stageLabel(h.stage) },
    { key: "position", header: tMuddakir("positionCol"), cell: (h) => (
      <Button type="button" size="sm" variant="ghost" onClick={() => setPositionOf(h)}>{tMuddakir("positionEdit")}</Button>
    ) },
    {
      key: "supervisor", header: tMuddakir("colSupervisor"),
      cell: (h) => transferingId === h.studentId ? (
        <div style={{ display: "flex", gap: sp(1), alignItems: "center", flexWrap: "wrap" }}>
          <Select value={transferSupId} onChange={(e) => setTransferSupId(e.target.value)} style={{ minWidth: 160 }} aria-label={tMuddakir("selectSupervisor")}>
            <option value="">— {tMuddakir("selectSupervisor")} —</option>
            {(data?.supervisors ?? []).map((s) => (
              <option key={s.id} value={s.id} disabled={s.full && s.id !== h.supervisorId}>
                {s.name} ({supervisorLoadLabel(s.load, s.max)})
              </option>
            ))}
          </Select>
          <Button type="button" size="sm" disabled={!transferSupId} onClick={() => { if (transferSupId) { void post({ action: "assign", studentId: h.studentId, supervisorId: transferSupId }, tMuddakir("assign")); setTransferingId(null); setTransferSupId(""); } }}>
            {tMuddakir("transferConfirm")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setTransferingId(null); setTransferSupId(""); }}>
            {tMuddakir("cancel")}
          </Button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
          <span style={{ fontSize: ui.text.xs }}>{h.supervisorName ?? tMuddakir("noSupervisor")}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setTransferingId(h.studentId); setTransferSupId(h.supervisorId ?? ""); }}>
            {tMuddakir("transferSupervisor")}
          </Button>
        </div>
      ),
    },
    { key: "delivery", header: tMuddakir("colDelivery"), cell: (h) => tMuddakir(deliveryKey(h.deliveryMode)) },
    { key: "track", header: tMuddakir("track"), cell: (h) => tMuddakir(h.track === 1 ? "track1" : h.track === 2 ? "track2" : "track3") },
    { key: "mode", header: tMuddakir("modeLabel"), cell: (h) => (
      <Button type="button" size="sm" variant="ghost"
        onClick={() => void post({ action: "mode", studentId: h.studentId, mode: h.mode === "ACTIVE" ? "REVIEW_ONLY" : "ACTIVE" }, tMuddakir("saved"))}>
        {h.mode === "ACTIVE" ? tMuddakir("setReviewOnly") : tMuddakir("setActive")}
      </Button>
    ) },
    { key: "tilawa", header: tMuddakir("tilawaSwitchLabel"), cell: (h) => (
      <Button type="button" size="sm" variant={h.tilawaEnabled ? "primary" : "ghost"}
        onClick={() => void post({ action: "toggle-tilawa", studentId: h.studentId, tilawaEnabled: !h.tilawaEnabled }, tMuddakir("saved"))}>
        {h.tilawaEnabled ? tMuddakir("tilawaOn") : tMuddakir("tilawaOff")}
      </Button>
    ) },
  ];

  // أعمدة المشرف (للقراءة فقط): بلا اختيار مشرف.
  const readColumns: Column<Hafiz>[] = [
    { key: "name", header: tMuddakir("colHafiz"), cell: (h) => <div style={{ minWidth: 180 }}><strong>{h.name}</strong><KhatmLine studentId={h.studentId} /></div> },
    { key: "stage", header: tMuddakir("colStage"), cell: (h) => stageLabel(h.stage) },
    { key: "delivery", header: tMuddakir("colDelivery"), cell: (h) => tMuddakir(deliveryKey(h.deliveryMode)) },
    { key: "track", header: tMuddakir("track"), cell: (h) => tMuddakir(h.track === 1 ? "track1" : h.track === 2 ? "track2" : "track3") },
  ];

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name} activeHref="/admin/muddakir"
      title={tMuddakir("adminTitle")}
      crumbs={[{ label: tMuddakir("crumbHome"), href: "/" }, { label: tMuddakir("crumbAdmin") }, { label: tMuddakir("adminTitle") }]}>

      {canManage && (
        <div style={{ display: "flex", justifyContent: "flex-end", margin: `${sp(1)} 0` }}>
          <a href="/admin/muddakir/import" style={{ color: ui.color.primary, fontSize: ui.text.xs, fontWeight: 600 }}>
            {tMuddakir("importLink")} <Arrow />
          </a>
        </div>
      )}
      {msg && <p style={{ color: ui.color.success, fontSize: ui.text.xs }}>{msg}</p>}
      {status === "loading" && <p style={{ color: ui.color.muted }}>{tMuddakir("loading")}</p>}
      {status === "error" && <p style={{ color: ui.color.danger }}>{tMuddakir("loadFailed")} <Button variant="ghost" size="sm" type="button" onClick={() => void load()}>{tMuddakir("retry")}</Button></p>}

      {status === "ready" && data && (
        canManage ? (
          <>
            {/* الإلحاق */}
            <h2 style={sectionTitle}>{tMuddakir("enrollFromCircles")}</h2>
            <Card style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap", padding: sp(3), marginBottom: sp(4) }}>
              <EnrollSearch studentId={enrollId} onSelect={setEnrollId} />
              <Select value={String(enrollTrack)} onChange={(e) => setEnrollTrack(Number(e.target.value) as 1 | 2 | 3)} style={{ width: "auto" }} aria-label={tMuddakir("track")}>
                <option value="1">{tMuddakir("track1")}</option>
                <option value="2">{tMuddakir("track2")}</option>
                <option value="3">{tMuddakir("track3")}</option>
              </Select>
              <Select value={enrollDelivery} onChange={(e) => setEnrollDelivery(e.target.value as "IN_PERSON" | "REMOTE")} style={{ width: "auto" }} aria-label={tMuddakir("colDelivery")}>
                <option value="IN_PERSON">{tMuddakir("deliveryInPerson")}</option>
                <option value="REMOTE">{tMuddakir("deliveryRemote")}</option>
              </Select>
              <Select value={enrollSupervisorId} onChange={(e) => setEnrollSupervisorId(e.target.value)} style={{ width: "auto", minWidth: 160 }} aria-label={tMuddakir("enrollSupervisor")}>
                <option value="">— {tMuddakir("enrollSupervisor")} —</option>
                {(data.supervisors ?? []).filter((s) => !s.full).map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({supervisorLoadLabel(s.load, s.max)})</option>
                ))}
              </Select>
              <label style={{ display: "flex", gap: sp(2), alignItems: "center", minHeight: 44, cursor: "pointer", fontSize: ui.text.xs }}>
                <input type="checkbox" checked={enrollKnown} onChange={(e) => { setEnrollKnown(e.target.checked); setEnrollDraft(newDraft()); }} style={{ width: 20, height: 20 }} />
                {tMuddakir("hasMemorized")} · {tMuddakir("direction")}
              </label>
              {enrollKnown && (
                <div data-testid="enroll-position" style={{ flexBasis: "100%", maxWidth: 480, minWidth: 0, display: "flex", flexDirection: "column", gap: sp(3) }}>
                  {!enrollMap.map && <p style={{ margin: 0, color: enrollMap.failed ? ui.color.danger : ui.color.muted }}>{tMuddakir(enrollMap.failed ? "loadFailed" : "loading")}</p>}
                  {enrollMap.map && <PositionEditor map={enrollMap.map} draft={enrollDraft} onChange={setEnrollDraft} />}
                  {enrollMap.map && enrollChoice && !enrollChoice.problem && <PositionSummary map={enrollMap.map} choice={enrollChoice} />}
                </div>
              )}
              <Button type="button" size="sm" disabled={!enrollId || (enrollKnown && (!enrollChoice || !!enrollChoice.problem))}
                onClick={async () => {
                  if (!enrollId) return;
                  const ok = await post({ action: "enroll", studentId: enrollId, deliveryMode: enrollDelivery, track: enrollTrack, supervisorId: enrollSupervisorId || undefined }, tMuddakir("enroll"));
                  if (!ok) return;
                  if (enrollKnown && enrollChoice) await post({ studentId: enrollId, start: true, fromNas: enrollDraft.fromNas, page: enrollChoice.page, memorized: enrollChoice.ranges }, tMuddakir("saved"), "/api/muddakir/position");
                  setEnrollId(""); setEnrollSupervisorId(""); setEnrollKnown(false); setEnrollDraft(newDraft());
                }}>
                {tMuddakir("enroll")}
              </Button>
            </Card>

            {/* قائمة الحفّاظ */}
            <h2 style={sectionTitle}>{tMuddakir("colHafiz")}</h2>
            <Table columns={manageColumns} rows={data.hafiz} empty={tMuddakir("noHafizYet")} />
          </>
        ) : (
          <>
            <h2 style={sectionTitle}>{tMuddakir("myHafiz")}</h2>
            <p style={{ color: ui.color.muted, margin: `0 0 ${sp(3)}`, fontSize: ui.text.xs }}>{tMuddakir("readOnlyView")}</p>
            {data.hafiz.length === 0
              ? <EmptyState title={tMuddakir("noHafizYet")} />
              : <Table columns={readColumns} rows={data.hafiz} empty={tMuddakir("noHafizYet")} />}
          </>
        )
      )}
      {canManage && positionOf && (
        <PositionDialog hafiz={positionOf} onClose={() => setPositionOf(null)}
          onSaved={(m) => { setPositionOf(null); void load().then(() => setMsg(m)); }} />
      )}
    </AppShell>
  );
}
