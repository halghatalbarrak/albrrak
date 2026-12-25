"use client";

import { Arrow } from "@/components/ui/Arrow";
import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { arNum } from "@/lib/format";
import { AppShell, Card, Button, Input, Select, Table, Badge, EmptyState, ui, sp, type Column } from "@/components/ui";
import type { MuddakirKey } from "@/i18n/ar/muddakir";
import { useT } from "@/i18n/useT";

// شاشة إعدادات التثبيت (و٤، §٩/§١٢): سلّم التثبيت والإعدادات المحصورة وبنود نقاط المدّكر وسجلّ
// الرفع المبكّر. المدير يُعدّل مباشرةً؛ والإداريّ تُصبح إجراءاته طلباً (الخادم يتفرّع). قراءةٌ للجميع.

type Evt = "MUDDAKIR_DAY_COMPLETE" | "MUDDAKIR_FACE_HEARD" | "MUDDAKIR_STAGE_COMPLETE" | "MUDDAKIR_SHORTFALL";
interface LadderRow { degreeNo: number; dailyJuz: number; khatmaDays: number; khatmaCount: number; active: boolean }
interface PointRow { id: string; nameAr: string; value: number; active: boolean; eventType: Evt }
interface RaiseRow { id: string; studentName: string; fromDegree: number; toDegree: number; atKhatma: number; by: string; createdAt: string }
interface Payload { canManage: boolean; ladder: LadderRow[]; settings: Record<string, unknown>; pointItems: PointRow[]; raises: RaiseRow[] }

// ── بيانات وصفيّة للإعدادات §٩: الاسم والخيارات والافتراضيّ ──
const DAY_OPTS = [
  { v: 0, label: "sunday" }, { v: 1, label: "monday" }, { v: 2, label: "tuesday" },
  { v: 3, label: "wednesday" }, { v: 4, label: "thursday" }, { v: 5, label: "friday" }, { v: 6, label: "saturday" },
];

type SettingKind = "select" | "day" | "tracks";
interface SettingMeta {
  key: string; labelKey: MuddakirKey;
  kind: SettingKind; opts?: number[]; defaultVal: number | string | null;
}
const SETTINGS_META: SettingMeta[] = [
  { key: "stageJuzCount",          labelKey: "settingStageJuzCount",          kind: "select", opts: [3,4,5,6,7,8,9,10],      defaultVal: 5  },
  { key: "newReps",                 labelKey: "settingNewReps",                kind: "select", opts: [10,15,20,25,30,35,40,50], defaultVal: 30 },
  { key: "firstCleanReps",          labelKey: "settingFirstCleanReps",         kind: "select", opts: [1,2,3,4,5],               defaultVal: 3  },
  { key: "yesterdayReps",           labelKey: "settingYesterdayReps",          kind: "select", opts: [5,8,10,12,15,20],         defaultVal: 10 },
  { key: "ribatWindowDays",         labelKey: "settingRibatWindowDays",        kind: "select", opts: [10,12,15,18,20,25,30],    defaultVal: 20 },
  { key: "reviewCycleDays",         labelKey: "settingReviewCycleDays",        kind: "select", opts: [5,6,7,10,14],             defaultVal: 7  },
  { key: "treatmentLineReps",       labelKey: "settingTreatmentLineReps",      kind: "select", opts: [5,8,10,12,15,20],         defaultVal: 10 },
  { key: "treatmentCleanSessions",  labelKey: "settingTreatmentCleanSessions", kind: "select", opts: [2,3,4,5],                 defaultVal: 3  },
  { key: "maxHafizPerSupervisor",   labelKey: "settingMaxHafizPerSupervisor",  kind: "select", opts: [1,2,3,4,5,6,7,8],         defaultVal: 4  },
  { key: "meetingDay",              labelKey: "settingMeetingDay",             kind: "day",                                      defaultVal: 3  },
  { key: "weakFaceThreshold",       labelKey: "settingWeakFaceThreshold",      kind: "select", opts: [1,2,3,4,5,6,7],           defaultVal: null },
  { key: "monthlyExcuseLimit",      labelKey: "settingMonthlyExcuseLimit",     kind: "select", opts: [1,2,3,4,5,6,7,8,9,10],   defaultVal: null },
  { key: "weeklySurpriseJuz",       labelKey: "settingWeeklySurpriseJuz",      kind: "select", opts: [1,2,3],                   defaultVal: 1  },
  { key: "permanentWardJuz",        labelKey: "settingPermanentWardJuz",       kind: "select", opts: [5,7,8,9,10],              defaultVal: 10 },
  { key: "tracks",                  labelKey: "settingTracks",                 kind: "tracks",                                   defaultVal: null },
];
const EVENTS: Evt[] = ["MUDDAKIR_DAY_COMPLETE", "MUDDAKIR_FACE_HEARD", "MUDDAKIR_STAGE_COMPLETE", "MUDDAKIR_SHORTFALL"];
const evtKey = (e: Evt): string =>
  e === "MUDDAKIR_DAY_COMPLETE" ? "evtDayComplete" : e === "MUDDAKIR_FACE_HEARD" ? "evtFaceHeard" : e === "MUDDAKIR_STAGE_COMPLETE" ? "evtStageComplete" : "evtShortfall";

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}
const sectionTitle: React.CSSProperties = { fontSize: ui.text.base, fontWeight: 700, margin: `${sp(5)} 0 ${sp(2)}` };

export default function MuddakirTathbitAdminPage() {
  const tMuddakir = useT("muddakir");
  const tp = useT("pages");
  const { me } = useMe();
  const [data, setData] = useState<Payload | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error" | "unauth">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  // local edit drafts (id → value).
  const [ladderDraft, setLadderDraft] = useState<Record<number, Partial<LadderRow>>>({});
  const [settingDraft, setSettingDraft] = useState<Record<string, unknown>>({});
  const [pointDraft, setPointDraft] = useState<Record<string, number>>({});
  const [newPoint, setNewPoint] = useState<{ nameAr: string; value: string; eventType: Evt }>({ nameAr: "", value: "", eventType: "MUDDAKIR_DAY_COMPLETE" });

  const load = useCallback(async () => {
    setStatus("loading"); setMsg(null);
    try {
      const t = await token();
      if (!t) { setStatus("unauth"); return; }
      const res = await fetch("/api/muddakir/admin", { headers: { authorization: `Bearer ${t}` } });
      if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
      if (!res.ok) { setStatus("error"); return; }
      setData((await res.json()) as Payload);
      setLadderDraft({}); setSettingDraft({}); setPointDraft({});
      setStatus("ready");
    } catch { setStatus("error"); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function act(body: Record<string, unknown>) {
    setMsg(null);
    const t = await token();
    if (!t) { setStatus("unauth"); return; }
    const res = await fetch("/api/muddakir/admin", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` }, body: JSON.stringify(body) });
    if (res.ok) { setMsg(res.status === 202 ? tMuddakir("savedAsRequest") : tMuddakir("saved")); await load(); }
    else { const j = (await res.json()) as { error?: string }; setMsg(j.error ?? tMuddakir("genericError")); }
  }

  if (status === "unauth")
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}>
        <p>{tMuddakir("needLogin")}</p>
        <a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{tMuddakir("login")}</a>
      </main>
    );

  const numInput = { width: 72 } as React.CSSProperties;

  const ladderColumns: Column<LadderRow>[] = [
    { key: "degreeNo", header: tMuddakir("ladderDegree"), cell: (d) => arNum(d.degreeNo) },
    { key: "dailyJuz", header: tMuddakir("ladderDailyJuz"), cell: (d) => (
      <Input type="number" min={1} style={numInput} defaultValue={d.dailyJuz} onChange={(e) => setLadderDraft((p) => ({ ...p, [d.degreeNo]: { ...p[d.degreeNo], dailyJuz: Number(e.target.value) } }))} aria-label={tMuddakir("ladderDailyJuz")} />
    ) },
    { key: "khatmaCount", header: tMuddakir("ladderKhatmaCount"), cell: (d) => (
      <Input type="number" min={1} style={numInput} defaultValue={d.khatmaCount} onChange={(e) => setLadderDraft((p) => ({ ...p, [d.degreeNo]: { ...p[d.degreeNo], khatmaCount: Number(e.target.value) } }))} aria-label={tMuddakir("ladderKhatmaCount")} />
    ) },
    { key: "active", header: tMuddakir("ladderActive"), cell: (d) => <Badge tone={d.active ? "success" : "neutral"}>{d.active ? "✓" : "—"}</Badge> },
    { key: "save", header: "", cell: (d) => (
      <span style={{ display: "flex", gap: sp(1) }}>
        <Button type="button" size="sm" disabled={!ladderDraft[d.degreeNo]} onClick={() => void act({ action: "ladder", degreeNo: d.degreeNo, patch: ladderDraft[d.degreeNo] })}>{tMuddakir("save")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => void act({ action: "ladder", degreeNo: d.degreeNo, patch: { active: !d.active } })}>{d.active ? "⊘" : "✓"}</Button>
      </span>
    ) },
  ];

  const raiseColumns: Column<RaiseRow>[] = [
    { key: "studentName", header: tMuddakir("raiseStudent"), cell: (r) => r.studentName },
    { key: "fromTo", header: tMuddakir("raiseFromTo"), cell: (r) => <>{arNum(r.fromDegree)} <Arrow /> {arNum(r.toDegree)}</> },
    { key: "atKhatma", header: tMuddakir("raiseAtKhatma"), cell: (r) => arNum(r.atKhatma) },
    { key: "by", header: tMuddakir("raiseBy"), cell: (r) => r.by },
  ];

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/admin/muddakir/tathbit"
      title={tMuddakir("tathbitAdminTitle")}
      crumbs={[{ label: tMuddakir("crumbHome"), href: "/" }, { label: tMuddakir("crumbAdmin") }, { label: tMuddakir("tathbitAdminTitle") }]}>


      {msg && <p style={{ color: ui.color.success, fontSize: ui.text.xs }}>{msg}</p>}
      {status === "loading" && <p style={{ color: ui.color.muted }}>{tMuddakir("loading")}</p>}
      {status === "error" && <p style={{ color: ui.color.danger }}>{tMuddakir("loadFailed")} <Button variant="ghost" size="sm" type="button" onClick={() => void load()}>{tMuddakir("retry")}</Button></p>}

      {status === "ready" && data && (
        <>
          {!data.canManage && <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{tMuddakir("readOnlyView")} — {tMuddakir("savedAsRequest")}.</p>}

          {/* سلّم التثبيت */}
          <h2 style={sectionTitle}>{tMuddakir("ladderTitle")}</h2>
          <Table columns={ladderColumns} rows={data.ladder} empty="—" />

          {/* الإعدادات §٩ */}
          <h2 style={sectionTitle}>{tMuddakir("settingsTitle")}</h2>
          <Card style={{ padding: sp(3), display: "flex", flexDirection: "column", gap: sp(2) }}>
            {SETTINGS_META.map((m) => {
              const raw = data.settings[m.key];
              const effVal = raw != null ? raw : m.defaultVal;
              const isTracksKind = m.kind === "tracks";

              if (isTracksKind) {
                const active: number[] = Array.isArray(raw) ? (raw as number[]) : [1, 2, 3];
                const draft = settingDraft[m.key] !== undefined ? (JSON.parse(settingDraft[m.key] as string) as number[]) : active;
                return (
                  <div key={m.key} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ minWidth: 220, fontSize: ui.text.xs }}>{tMuddakir(m.labelKey)}</span>
                    {[1, 2, 3].map((t) => (
                      <label key={t} style={{ display: "flex", alignItems: "center", gap: sp(1), cursor: "pointer", fontSize: ui.text.xs }}>
                        <input type="checkbox" checked={draft.includes(t)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...draft, t].sort() : draft.filter((x) => x !== t);
                            setSettingDraft((p) => ({ ...p, [m.key]: JSON.stringify(next) }));
                          }} />
                        {t === 1 ? tMuddakir("track1") : t === 2 ? tMuddakir("track2") : tMuddakir("track3")}
                      </label>
                    ))}
                    <Button type="button" size="sm" disabled={settingDraft[m.key] === undefined}
                      onClick={() => { const v = JSON.parse(settingDraft[m.key] as string) as number[]; void act({ action: "setting", key: m.key, value: v }); }}>{tMuddakir("save")}</Button>
                  </div>
                );
              }

              if (m.kind === "day") {
                const curDay = effVal != null ? String(effVal) : "3";
                return (
                  <div key={m.key} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ minWidth: 220, fontSize: ui.text.xs }}>{tMuddakir(m.labelKey)}</span>
                    <Select aria-label={tMuddakir(m.labelKey)} style={{ width: "auto" }}
                      value={settingDraft[m.key] !== undefined ? String(settingDraft[m.key]) : curDay}
                      onChange={(e) => setSettingDraft((p) => ({ ...p, [m.key]: e.target.value }))}>
                      {DAY_OPTS.map((d) => <option key={d.v} value={d.v}>{tp(d.label)}</option>)}
                    </Select>
                    <Button type="button" size="sm"
                      disabled={settingDraft[m.key] === undefined || String(settingDraft[m.key]) === curDay}
                      onClick={() => void act({ action: "setting", key: m.key, value: Number(settingDraft[m.key]) })}>{tMuddakir("save")}</Button>
                  </div>
                );
              }

              // select عاديّ
              const curNum = effVal != null ? String(effVal) : "";
              return (
                <div key={m.key} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ minWidth: 220, fontSize: ui.text.xs }}>{tMuddakir(m.labelKey)}</span>
                  <Select aria-label={tMuddakir(m.labelKey)} style={{ width: "auto" }}
                    value={settingDraft[m.key] !== undefined ? String(settingDraft[m.key]) : curNum}
                    onChange={(e) => setSettingDraft((p) => ({ ...p, [m.key]: e.target.value }))}>
                    {m.defaultVal == null && <option value="">{tMuddakir("settingNotSet")}</option>}
                    {(m.opts ?? []).map((o) => <option key={o} value={o}>{arNum(o)}</option>)}
                  </Select>
                  <Button type="button" size="sm"
                    disabled={settingDraft[m.key] === undefined || String(settingDraft[m.key]) === curNum}
                    onClick={() => void act({ action: "setting", key: m.key, value: Number(settingDraft[m.key]) })}>{tMuddakir("save")}</Button>
                </div>
              );
            })}
          </Card>

          {/* بنود النقاط */}
          <h2 style={sectionTitle}>{tMuddakir("pointItemsTitle")}</h2>
          <Card style={{ padding: sp(3), display: "flex", flexDirection: "column", gap: sp(2), marginBottom: sp(2) }}>
            {data.pointItems.map((it) => (
              <div key={it.id} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ minWidth: 160 }}><strong>{it.nameAr}</strong> <Badge tone="neutral">{tMuddakir(evtKey(it.eventType))}</Badge></span>
                <Input type="number" style={{ width: 80 }} defaultValue={it.value} onChange={(e) => setPointDraft((p) => ({ ...p, [it.id]: Number(e.target.value) }))} aria-label={tMuddakir("pointItemValue")} />
                <Badge tone={it.active ? "success" : "neutral"}>{it.active ? tMuddakir("pointItemActive") : "—"}</Badge>
                <Button type="button" size="sm" disabled={pointDraft[it.id] === undefined}
                  onClick={() => void act({ action: "pointItem", id: it.id, nameAr: it.nameAr, value: pointDraft[it.id], eventType: it.eventType, active: it.active })}>{tMuddakir("save")}</Button>
              </div>
            ))}
            {data.pointItems.length === 0 && <span style={{ color: ui.color.muted, fontSize: ui.text.xs }}>—</span>}
          </Card>
          {/* إضافة بند */}
          <Card style={{ padding: sp(3), display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
            <Input placeholder={tMuddakir("pointItemName")} value={newPoint.nameAr} onChange={(e) => setNewPoint((p) => ({ ...p, nameAr: e.target.value }))} style={{ width: "auto", minWidth: 160 }} aria-label={tMuddakir("pointItemName")} />
            <Input type="number" placeholder={tMuddakir("pointItemValue")} value={newPoint.value} onChange={(e) => setNewPoint((p) => ({ ...p, value: e.target.value }))} style={{ width: 96 }} aria-label={tMuddakir("pointItemValue")} />
            <Select value={newPoint.eventType} onChange={(e) => setNewPoint((p) => ({ ...p, eventType: e.target.value as Evt }))} style={{ width: "auto" }} aria-label={tMuddakir("pointItemEvent")}>
              {EVENTS.map((e) => <option key={e} value={e}>{tMuddakir(evtKey(e))}</option>)}
            </Select>
            <Button type="button" size="sm" disabled={!newPoint.nameAr.trim() || !newPoint.value}
              onClick={() => { void act({ action: "pointItem", nameAr: newPoint.nameAr, value: Number(newPoint.value), eventType: newPoint.eventType }); setNewPoint({ nameAr: "", value: "", eventType: "MUDDAKIR_DAY_COMPLETE" }); }}>{tMuddakir("addPointItem")}</Button>
          </Card>

          {/* سجلّ الرفع المبكّر */}
          <h2 style={sectionTitle}>{tMuddakir("raisesTitle")}</h2>
          {data.raises.length === 0 ? <EmptyState title={tMuddakir("noRaises")} /> : <Table columns={raiseColumns} rows={data.raises} empty={tMuddakir("noRaises")} />}

          {/* §١٣ — مُعين التسميع (تجريبيّ) */}
          <h2 style={sectionTitle}>{tMuddakir("tilawaTitle")}</h2>
          <p style={{ fontSize: ui.text.xs, color: ui.color.muted }}>
            {tMuddakir("tathbitTilawaDesc")}{" "}
            <a href="/admin/muddakir/tilawa" style={{ color: ui.color.primary }}>{tMuddakir("tilawaSettingsLink")}</a>
          </p>
        </>
      )}
    </AppShell>
  );
}
