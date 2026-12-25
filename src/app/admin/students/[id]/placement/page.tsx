"use client";

import { useDataText } from "@/i18n/useDataText";
import { use, useCallback, useEffect, useRef, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { useRouter } from "next/navigation";
import { KhatmCard } from "@/components/Khatm";
import { AppShell, Card, Button, Input, Select, Field, Badge, Table, ui, sp, type Column } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";
import { MARAQI_SURAH_ORDER } from "@/lib/maraqi-order";
import { JUZ_BOUNDS } from "@/lib/juz-bounds";
import { gridToPlacement, currentJuzSurahs, type GridInput } from "@/lib/maraqi-grid";
import { useT } from "@/i18n/useT";

interface Range { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }
interface HistoryRow { program: string; enteredAt: string; exitedAt: string | null; reason: string; actor: string | null }
interface View {
  full?: boolean;
  studentName: string;
  programKey: "QAIDAH_MADANIYYAH" | "MARAQI" | "WEEKLY" | null;
  pending: { programKey: string; from: string } | null;
  programs: { id: string; key: string; nameAr: string }[];
  qaidah: { currentLessonId: string | null; lessons: { id: string; nameAr: string; chapterName: string | null }[] } | null;
  maraqi: { reachedSurah: number | null; reachedAyah: number | null; outOfOrder: Range[]; track: { id: string; nameAr: string; source: string | null; startedAt: string } | null } | null;
  history: HistoryRow[];
}
const REASON_KEY: Record<string, string> = { ASSIGNMENT: "reasonAssignment", READING_TEST: "reasonReadingTest", GRADUATION: "reasonGraduation", CHANGE: "reasonChange" };

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}
const PROG_KEY: Record<string, string> = { QAIDAH_MADANIYYAH: "progQaidah", MARAQI: "progMaraqi", WEEKLY: "progWeekly" };

interface TargetBound { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }
interface TargetPreview {
  status: string;
  newHifz: { kind: string; bound?: TargetBound; awaitingApproval?: boolean } | null;
  tarseekh: TargetBound[];
  murajaah: { todaySlice: TargetBound[] } | null;
}

export default function StudentPlacementPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useT("students");
  const { id } = use(params);
  const { me } = useMe();
  const router = useRouter();
  const [v, setV] = useState<View | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [targetPreview, setTargetPreview] = useState<TargetPreview | null>(null);

  const load = useCallback(async () => {
    const tok = await token(); if (!tok) { window.location.href = "/login"; return; }
    const res = await fetch(`/api/students/${id}/placement`, { headers: { authorization: `Bearer ${tok}` } });
    if (res.status === 403) { setLoadErr(t("placementNoPermission")); return; }
    if (!res.ok) { setLoadErr(t("fetchPlacementFailed")); return; }
    setV((await res.json()) as View); setLoadErr(null);
  }, [id, t]);

  const loadTarget = useCallback(async () => {
    const tok = await token(); if (!tok) return;
    const res = await fetch(`/api/students/${id}/today-target`, { headers: { authorization: `Bearer ${tok}` } });
    if (res.ok) setTargetPreview((await res.json()) as TargetPreview);
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  async function post(body: Record<string, unknown>, onSuccess: () => void) {
    setSaving(true); setMsg(null); setFieldErr(null);
    const tok = await token(); if (!tok) { setSaving(false); return; }
    const res = await fetch(`/api/students/${id}/placement`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify(body),
    });
    setSaving(false);
    if (res.ok) { onSuccess(); }
    else { const j = (await res.json().catch(() => ({}))) as { error?: string }; setFieldErr(j.error ?? t("executeFailed")); }
  }

  const Shell = ({ children }: { children: React.ReactNode }) => (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={v?.full === false ? "/admin/placement" : "/admin/students"}
      title={`${t("placementTitlePrefix")}${v?.studentName ?? ""}`}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, v?.full === false ? { label: t("crumbPlacement"), href: "/admin/placement" } : { label: t("crumbStudents"), href: "/admin/students" }, { label: t("crumbPlacement") }]}>{children}</AppShell>
  );

  if (loadErr && !v) return <Shell><p style={{ color: ui.color.danger }}>{loadErr}</p></Shell>;
  if (!v) return <Shell><p style={{ color: ui.color.muted }}>{t("loading")}</p></Shell>;

  return (
    <Shell>
      {msg && <p style={{ color: ui.color.success, fontSize: ui.text.xs }}>{msg}</p>}

      <KhatmCard studentId={id} />
      {/* البرنامج الحاليّ + المعلّق + تغييره */}
      {v.full !== false && <ChangeProgram v={v} saving={saving} fieldErr={fieldErr} onSave={(programId) => post({ action: "change-program", programId }, () => { setMsg(t("programChanged")); void load(); })} />}

      {/* التسكين بحسب البرنامج */}
      {v.programKey === "QAIDAH_MADANIYYAH" && v.qaidah && (
        <QaidahPlacement q={v.qaidah} saving={saving} fieldErr={fieldErr} onSave={(currentLessonId) => post({ action: "place-qaidah", currentLessonId }, () => router.push(v.full === false ? "/admin/placement" : "/admin/students"))} />
      )}
      {v.programKey === "MARAQI" && v.maraqi && (
        <>
          <MaraqiPlacement m={v.maraqi} saving={saving} fieldErr={fieldErr} onSave={(p) => post({ action: "place-maraqi", ...p }, () => { if (v.full === false) { router.push("/admin/placement"); return; } setMsg(t("placedOnMaraqi")); setTargetPreview(null); void load(); void loadTarget(); })} />
          {targetPreview && <TodayPreviewCard preview={targetPreview} />}
          {v.full !== false && <TrackSection studentId={id} track={v.maraqi.track} onSaved={() => void load()} />}
        </>
      )}

      {/* ق٦: تاريخ البرامج — قراءةٌ فقط */}
      <ProgramHistory rows={v.history} />
    </Shell>
  );
}

function ProgramHistory({ rows }: { rows: HistoryRow[] }) {
  const { hijri } = useFormat();
  const t = useT("students");
  if (rows.length === 0) return null;
  const cols: Column<HistoryRow>[] = [
    { key: "program", header: t("colProgram"), cell: (r) => <strong>{r.program}</strong> },
    { key: "in", header: t("colIn"), cell: (r) => hijri(r.enteredAt) },
    { key: "out", header: t("colOut"), cell: (r) => (r.exitedAt ? hijri(r.exitedAt) : t("stillActive")) },
    { key: "reason", header: t("colReason"), cell: (r) => t(REASON_KEY[r.reason] ?? r.reason) },
    { key: "actor", header: t("colActor"), cell: (r) => r.actor ?? t("systemActor") },
  ];
  return (
    <div style={{ marginTop: sp(5) }}>
      <h2 style={{ fontSize: ui.text.lg, fontWeight: 700 }}>{t("programHistoryTitle")}</h2>
      <Table columns={cols} rows={rows} />
    </div>
  );
}

function ChangeProgram({ v, saving, fieldErr, onSave }: { v: View; saving: boolean; fieldErr: string | null; onSave: (programId: string) => void }) {
  const td = useDataText();
  const t = useT("students");
  const current = v.programs.find((p) => p.key === v.programKey);
  const [sel, setSel] = useState(current?.id ?? "");
  useEffect(() => { setSel(current?.id ?? ""); }, [current?.id]);
  return (
    <Card style={{ marginBottom: sp(4) }}>
      <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, marginTop: 0 }}>{t("programTitle")}</h2>
      <div style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
        <Badge tone="primary">{v.programKey ? t(PROG_KEY[v.programKey]!) : t("noProgram")}</Badge>
        {v.pending && <Badge tone="bronze">{t("movesToPrefix")}{t(PROG_KEY[v.pending.programKey]!)}{t("movesToIn")}{v.pending.from}</Badge>}
      </div>
      <div style={{ display: "flex", gap: sp(2), marginTop: sp(3), flexWrap: "wrap", alignItems: "center" }}>
        <Select value={sel} onChange={(e) => setSel(e.target.value)} style={{ minWidth: 180 }}>
          {v.programs.map((p) => <option key={p.id} value={p.id}>{td(p.nameAr)}</option>)}
        </Select>
        <Button variant="bronze" size="sm" disabled={!sel || sel === current?.id || saving} onClick={() => onSave(sel)}>
          {saving ? t("savingBtn") : t("changeProgram")}
        </Button>
        {fieldErr && <span style={{ fontSize: ui.text.xs, color: ui.color.danger }}>{fieldErr}</span>}
      </div>
      {v.pending && <p style={{ fontSize: ui.text.xs, color: ui.color.muted, marginBottom: 0 }}>{t("changeCancelsPending")}</p>}
    </Card>
  );
}

function QaidahPlacement({ q, saving, fieldErr, onSave }: { q: NonNullable<View["qaidah"]>; saving: boolean; fieldErr: string | null; onSave: (lessonId: string) => void }) {
  const td = useDataText();
  const t = useT("students");
  const [sel, setSel] = useState(q.currentLessonId ?? q.lessons[0]?.id ?? "");
  const idx = q.lessons.findIndex((l) => l.id === sel);
  return (
    <Card>
      <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, marginTop: 0 }}>{t("qaidahPlacementTitle")}</h2>
      <Field label={t("currentLessonLabel")}>
        <Select value={sel} onChange={(e) => setSel(e.target.value)}>
          {q.lessons.map((l) => <option key={l.id} value={l.id}>{l.chapterName ? `${td(l.chapterName)} — ` : ""}{td(l.nameAr)}</option>)}
        </Select>
      </Field>
      <p style={{ fontSize: ui.text.xs, color: ui.color.muted }}>
        {t("lessonsBeforePrefix")}<strong>{idx < 0 ? 0 : idx}</strong>{t("lessonsBeforeSuffix")}
      </p>
      {fieldErr && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, margin: "4px 0" }}>{fieldErr}</p>}
      <Button onClick={() => sel && onSave(sel)} disabled={!sel || saving}>
        {saving ? t("savingBtn") : t("savePlacement")}
      </Button>
    </Card>
  );
}

// تسكين مراقي بالقرار (أ): شبكة الأجزاء الثلاثين للمحفوظ كاملاً + منتقي موضع الوصول
// بأسماء السور + تأشير سورٍ مفردة بأسمائها (قابلة للبحث) + نطاقاتٌ دقيقة (متقدّم) + معاينةٌ
// بالأسماء. تُترجَم كلّها عبر gridToPlacement إلى MaraqiPlacement القائم بلا تغييرٍ في الخادم.
function MaraqiPlacement({ m, saving, fieldErr, onSave }: { m: NonNullable<View["maraqi"]>; saving: boolean; fieldErr: string | null; onSave: (p: { reachedSurah: number | null; reachedAyah: number | null; outOfOrder: Range[] }) => void }) {
  const { formatAyah, surahName } = useFormat();
  const t = useT("students");
  const [juz, setJuz] = useState<Set<number>>(new Set());
  const [rs, setRs] = useState(m.reachedSurah?.toString() ?? "");
  const [ra, setRa] = useState(m.reachedAyah?.toString() ?? "");
  const [singles, setSingles] = useState<Set<number>>(new Set());
  const [ranges, setRanges] = useState<Range[]>(m.outOfOrder);
  const [q, setQ] = useState("");
  const [adv, setAdv] = useState(false);
  const [nr, setNr] = useState({ fromSurah: "", fromAyah: "", toSurah: "", toAyah: "" });

  const toggle = (set: Set<number>, n: number, upd: (s: Set<number>) => void) => {
    const next = new Set(set);
    if (next.has(n)) next.delete(n); else next.add(n);
    upd(next);
  };
  const addRange = () => {
    const r = { fromSurah: +nr.fromSurah, fromAyah: +nr.fromAyah, toSurah: +nr.toSurah, toAyah: +nr.toAyah };
    if ([r.fromSurah, r.fromAyah, r.toSurah, r.toAyah].every((n) => Number.isFinite(n) && n > 0)) {
      setRanges([...ranges, r]); setNr({ fromSurah: "", fromAyah: "", toSurah: "", toAyah: "" });
    }
  };

  const input: GridInput = {
    fullyMemorizedJuz: [...juz],
    reachedSurah: rs ? +rs : null,
    reachedAyah: ra ? +ra : null,
    singleSurahs: [...singles],
    preciseRanges: ranges,
  };
  const preview = gridToPlacement(input);

  const filtered = Array.from({ length: 114 }, (_, i) => ({ s: i + 1, name: surahName(i + 1) })).filter(({ name }) => name.toLowerCase().includes(q.trim().toLowerCase()));
  const num: React.CSSProperties = { width: 64 };

  return (
    <Card style={{ display: "flex", flexDirection: "column", gap: sp(4) }}>
      <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, margin: 0 }}>{t("maraqiPlacementTitle")}</h2>

      {/* ١) شبكة الأجزاء الثلاثين — محفوظٌ كاملاً */}
      <div>
        <div style={{ fontSize: ui.text.base, fontWeight: 600, marginBottom: sp(2) }}>{t("fullyMemorizedJuz")}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: sp(2) }}>
          {JUZ_BOUNDS.map((b) => {
            const on = juz.has(b.juz);
            return (
              <button key={b.juz} type="button" onClick={() => toggle(juz, b.juz, setJuz)}
                title={formatAyah(b.startSurah, b.startAyah, b.endSurah, b.endAyah)}
                style={{
                  padding: `${sp(2)} ${sp(1)}`, borderRadius: ui.radius.md, cursor: "pointer",
                  border: `1px solid ${on ? ui.color.primary : ui.color.border}`,
                  background: on ? ui.color.primary : ui.color.surface, color: on ? ui.color.onPrimary : ui.color.text,
                  fontSize: ui.text.xs, fontWeight: 600, textAlign: "center",
                }}>
                {t("juzWord")} {arNum(b.juz)}
              </button>
            );
          })}
        </div>
      </div>

      {/* ٢) موضع الوصول في الجزء الجاري — منتقي السور بالأسماء ثمّ رقم الآية */}
      <Field label={t("reachedPointLabel")}>
        <div style={{ fontSize: ui.text.xs, color: ui.color.muted, marginBottom: sp(2) }}>
          {t("reachedPointNote")}
        </div>
        <div style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
          <Select value={rs} onChange={(e) => setRs(e.target.value)} style={{ minWidth: 160 }}>
            <option value="">{t("chooseSurah")}</option>
            {MARAQI_SURAH_ORDER.map((s) => <option key={s} value={s}>{surahName(s)}</option>)}
          </Select>
          <Input style={num} type="number" placeholder={t("ayahPlaceholder")} value={ra} onChange={(e) => setRa(e.target.value)} />
          {rs && <Button variant="ghost" size="sm" onClick={() => { setRs(""); setRa(""); }}>{t("clear")}</Button>}
        </div>
      </Field>

      {/* ٣) سورٌ مفردة محفوظةٌ خارج الترتيب — بأسمائها، قائمةٌ قابلةٌ للبحث */}
      <div>
        <div style={{ fontSize: ui.text.base, fontWeight: 600, marginBottom: sp(2) }}>{t("singleSurahsTitle")}</div>
        <Input placeholder={t("surahSearchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: sp(2) }} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: sp(2), maxHeight: 168, overflowY: "auto", padding: sp(2), paddingBottom: sp(5) }}>
          {filtered.map(({ s, name }) => {
            const on = singles.has(s);
            return (
              <button key={s} type="button" onClick={() => toggle(singles, s, setSingles)}
                style={{
                  padding: `2px ${sp(2)}`, borderRadius: ui.radius.full, cursor: "pointer",
                  border: `1px solid ${on ? ui.color.primary : ui.color.goldLine}`,
                  background: on ? ui.color.primary : ui.color.surface, color: on ? ui.color.onPrimary : ui.color.text, fontSize: ui.text.xs,
                }}>
                {name}
              </button>
            );
          })}
        </div>
      </div>

      {/* ٤) نطاقاتٌ دقيقة — خيارٌ متقدّم */}
      <div>
        <Button variant="ghost" size="sm" onClick={() => setAdv((a) => !a)}>{adv ? "▾" : "▸"} {t("preciseRangesToggle")}</Button>
        {adv && (
          <div style={{ marginTop: sp(2) }}>
            {ranges.map((r, i) => (
              <div key={i} style={{ display: "flex", gap: sp(2), alignItems: "center", fontSize: ui.text.xs, marginBottom: 4 }}>
                <span>{formatAyah(r.fromSurah, r.fromAyah, r.toSurah, r.toAyah)}</span>
                <Button variant="ghost" size="sm" onClick={() => setRanges(ranges.filter((_, j) => j !== i))}>{t("delete")}</Button>
              </div>
            ))}
            <div style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap", marginTop: sp(1) }}>
              <span style={{ fontSize: ui.text.xs }}>{t("rangeFrom")}</span>
              <Input style={num} type="number" placeholder={t("surahPlaceholder")} value={nr.fromSurah} onChange={(e) => setNr({ ...nr, fromSurah: e.target.value })} />:
              <Input style={num} type="number" placeholder={t("ayahPlaceholder")} value={nr.fromAyah} onChange={(e) => setNr({ ...nr, fromAyah: e.target.value })} />
              <span style={{ fontSize: ui.text.xs }}>{t("rangeTo")}</span>
              <Input style={num} type="number" placeholder={t("surahPlaceholder")} value={nr.toSurah} onChange={(e) => setNr({ ...nr, toSurah: e.target.value })} />:
              <Input style={num} type="number" placeholder={t("ayahPlaceholder")} value={nr.toAyah} onChange={(e) => setNr({ ...nr, toAyah: e.target.value })} />
              <Button variant="ghost" size="sm" onClick={addRange}>{t("addRange")}</Button>
            </div>
          </div>
        )}
      </div>

      {/* معاينةٌ فوريّة بالأسماء */}
      <div style={{ background: ui.color.soft, borderRadius: ui.radius.md, padding: sp(3), fontSize: ui.text.xs, display: "flex", flexDirection: "column", gap: sp(1) }}>
        <div>{t("previewReachedLabel")}<strong>{preview.reachedSurah ? formatAyah(preview.reachedSurah, preview.reachedAyah ?? 1) : t("previewNone")}</strong></div>
        {preview.reachedSurah != null && currentJuzSurahs(preview.reachedSurah, preview.reachedAyah).length > 0 && (
          <div>{t("previewCurrentJuzLabel")}<span style={{ color: ui.color.text }}>{currentJuzSurahs(preview.reachedSurah, preview.reachedAyah).map((s) => surahName(s)).join(" · ")}</span></div>
        )}
        <div>
          {t("previewOutOfOrderLabel")}{preview.outOfOrder.length === 0 ? <span style={{ color: ui.color.muted }}>{t("previewOutOfOrderNone")}</span>
            : preview.outOfOrder.map((r, i) => <span key={i} style={{ display: "inline-block", padding: "2px 8px", borderRadius: ui.radius.full, border: `1px solid ${ui.color.goldLine}`, margin: "2px" }}>{formatAyah(r.fromSurah, r.fromAyah, r.toSurah, r.toAyah)}</span>)}
        </div>
        <div style={{ color: ui.color.muted }}>{t("previewFootnote")}</div>
      </div>

      {fieldErr && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, margin: "4px 0" }}>{fieldErr}</p>}
      <Button onClick={() => onSave(preview)} disabled={saving}>
        {saving ? t("savingBtn") : t("savePlacement")}
      </Button>
    </Card>
  );
}

type TrackInfo = { id: string; nameAr: string; source: string | null; startedAt: string } | null;
interface TrackOption { id: string; nameAr: string; linesPerDay: number; ordinal: number }

const SOURCE_KEY: Record<string, string> = {
  MANUAL: "trackSourceManual", AUTO_FROM_FRONTIER: "trackSourceAuto",
  PACE_TEST: "trackSourcePaceTest", RAISE: "trackSourceRaise", BULK: "trackSourceBulk",
};

function TrackSection({ studentId, track, onSaved }: { studentId: string; track: TrackInfo; onSaved: () => void }) {
  const td = useDataText();
  const t = useT("students");
  const [editing, setEditing] = useState(false);
  const [tracks, setTracks] = useState<TrackOption[]>([]);
  const [suggestedId, setSuggestedId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [recalcing, setRecalcing] = useState(false);
  const [recalcMsg, setRecalcMsg] = useState<string | null>(null);
  const loaded = useRef(false);

  const recalc = async () => {
    setRecalcing(true); setRecalcMsg(null);
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    const tok = session?.access_token ?? null;
    const res = await fetch(`/api/students/${studentId}/recalc-track-from-placement`, {
      method: "POST", headers: tok ? { authorization: `Bearer ${tok}` } : {},
    });
    setRecalcing(false);
    if (res.ok) {
      const j = (await res.json()) as { assigned: boolean };
      setRecalcMsg(j.assigned ? t("trackRecalcDone") : t("trackAlreadySet"));
      if (j.assigned) onSaved();
    }
  };

  useEffect(() => {
    if (!editing || loaded.current) return;
    loaded.current = true;
    void (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      const tok = session?.access_token ?? null;
      const res = await fetch(`/api/students/${studentId}/track-suggestion`, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
      if (res.ok) {
        const j = (await res.json()) as { suggestedTrackId: string | null; availableTracks: TrackOption[] };
        setTracks(j.availableTracks); setSuggestedId(j.suggestedTrackId);
        setSelectedId(track?.id ?? j.suggestedTrackId ?? j.availableTracks[0]?.id ?? "");
      }
    })();
  }, [editing, studentId, track?.id]);

  const save = async () => {
    if (!selectedId) return;
    setSaving(true); setErr(null);
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    const tok = session?.access_token ?? null;
    const res = await fetch(`/api/students/${studentId}/assign-track`, {
      method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
      body: JSON.stringify({ trackId: selectedId, ...(note.trim() ? { note: note.trim() } : {}) }),
    });
    setSaving(false);
    if (res.ok) { setEditing(false); loaded.current = false; onSaved(); }
    else { const j = (await res.json().catch(() => ({}))) as { error?: string }; setErr(j.error ?? t("trackSaved")); }
  };

  const isBelowSuggested = suggestedId && tracks.find((x) => x.id === suggestedId)
    ? (tracks.find((x) => x.id === selectedId)?.ordinal ?? 0) < (tracks.find((x) => x.id === suggestedId)!.ordinal)
    : false;

  return (
    <Card style={{ marginTop: sp(4) }}>
      <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, marginTop: 0 }}>{t("trackSectionTitle")}</h2>
      {!track ? (
        <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
          <p style={{ color: ui.color.muted, fontSize: ui.text.xs, margin: 0 }}>{t("trackNoTrack")}</p>
          <div style={{ display: "flex", alignItems: "center", gap: sp(2) }}>
            <Button size="sm" variant="primary" disabled={recalcing} onClick={() => void recalc()}>
              {recalcing ? t("savingBtn") : t("trackRecalcBtn")}
            </Button>
            {recalcMsg && <span style={{ fontSize: ui.text.xs, color: ui.color.success }}>{recalcMsg}</span>}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: sp(3), flexWrap: "wrap", alignItems: "center", marginBottom: sp(3) }}>
          <Badge tone="primary">{td(track.nameAr)}</Badge>
          {track.source && <Badge tone="neutral">{t(SOURCE_KEY[track.source] ?? "trackSourceUnknown")}</Badge>}
          <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("trackSinceLabel")} {track.startedAt}</span>
        </div>
      )}
      {!editing && (
        <Button size="sm" variant="bronze" onClick={() => setEditing(true)}>{t("trackChangeBtnLabel")}</Button>
      )}
      {editing && (
        <div style={{ display: "flex", flexDirection: "column", gap: sp(2), marginTop: sp(2) }}>
          {tracks.length > 0 && (
            <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}
              style={{ fontFamily: ui.font, padding: `${sp(1)} ${sp(2)}`, borderRadius: ui.radius.sm, border: `1px solid ${ui.color.border}`, background: ui.color.surface, color: ui.color.text }}>
              {tracks.map((x) => (
                <option key={x.id} value={x.id}>{td(x.nameAr)}{x.id === suggestedId ? " ★" : ""}</option>
              ))}
            </select>
          )}
          <Input placeholder={isBelowSuggested ? t("noteRequiredPlacement") : t("noteOptionalPlacement")} value={note} onChange={(e) => setNote(e.target.value)} />
          {err && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, margin: 0 }}>{err}</p>}
          <div style={{ display: "flex", gap: sp(2) }}>
            <Button size="sm" variant="primary" disabled={saving || !selectedId || (isBelowSuggested && !note.trim())} onClick={() => void save()}>{saving ? t("savingBtn") : t("trackSaveBtn")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>{t("cancelBtn")}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function TodayPreviewCard({ preview: p }: { preview: TargetPreview }) {
  const { formatAyah } = useFormat();
  const tm = useT("maraqi");
  const t = useT("students");
  const hifz = p.newHifz?.kind === "NEW" || p.newHifz?.kind === "REPEAT" ? p.newHifz.bound : null;
  const trs = p.tarseekh[0];
  const mrj = p.murajaah?.todaySlice[0];
  if (p.status !== "ACTIVE") return (
    <Card style={{ marginTop: sp(3), fontSize: ui.text.xs, color: ui.color.muted }}>
      {t("placementPreviewTitle")}: {t("placementPreviewInactive")}
    </Card>
  );
  return (
    <Card data-testid="today-preview" style={{ marginTop: sp(3), display: "flex", flexDirection: "column", gap: sp(2) }}>
      <div style={{ fontSize: ui.text.base, fontWeight: 600 }}>{t("placementPreviewTitle")}</div>
      <div style={{ fontSize: ui.text.xs }}>
        <span style={{ color: ui.color.muted }}>{t("placementPreviewNextHifz")}</span>
        <strong>
          {hifz ? formatAyah(hifz.fromSurah, hifz.fromAyah, hifz.toSurah, hifz.toAyah)
            : p.newHifz?.kind === "HELD" ? tm(p.newHifz.awaitingApproval ? "heldAwaiting" : "heldForHasad")
            : p.newHifz?.kind === "COMPLETED" ? t("placementPreviewCompleted")
            : t("placementPreviewNoTrack")}
        </strong>
      </div>
      {trs && (
        <div style={{ fontSize: ui.text.xs }}>
          <span style={{ color: ui.color.muted }}>{t("placementPreviewTarseekh")}</span>
          <span>{formatAyah(trs.fromSurah, trs.fromAyah, trs.toSurah, trs.toAyah)}</span>
        </div>
      )}
      {mrj && (
        <div style={{ fontSize: ui.text.xs }}>
          <span style={{ color: ui.color.muted }}>{t("placementPreviewMurajaah")}</span>
          <span>{formatAyah(mrj.fromSurah, mrj.fromAyah, mrj.toSurah, mrj.toAyah)}</span>
        </div>
      )}
    </Card>
  );
}
