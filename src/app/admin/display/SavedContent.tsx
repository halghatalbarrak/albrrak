"use client";

import { useState } from "react";

import { useDataText } from "@/i18n/useDataText";
import { useFormat } from "@/i18n/useFormat";
import { useT } from "@/i18n/useT";
import { Badge, Button, Card, Input, SectionTitle, Select, sp, ui } from "@/components/ui";
import { arNum } from "@/lib/format";
import { fill } from "@/lib/ui-format";

// العروض المحفوظة لشاشة: شرائحها ومجموعات حلقاتها ومواعيدها. لا يُحذف منها شيءٌ بتغيّر الجدول.

export type CopyStatus = "ready" | "legacy" | "keyMissing" | "none";
export interface ScreenRow { id: string; kind: "MOSQUE" | "HOME"; nameAr: string; studentId: string | null; active: boolean; hasActiveToken: boolean; copy: CopyStatus }
export interface Program { id: string; nameAr: string }
export interface CircleItem { id: string; nameAr: string }
export interface GroupRow { id: string; nameAr: string; circleIds: string[]; minStudents: number }
export interface Slide { id: string; ordinal: number; kind: "PROGRAM" | "IMAGE" | "GROUP"; durationSec: number; programNameAr: string | null; imageUrl: string | null; groupNameAr: string | null; active: boolean }
export type StartMode = "PRAYER" | "FIXED";
export type Prayer = "FAJR" | "DHUHR" | "ASR" | "MAGHRIB" | "ISHA";
export type Rel = "AFTER" | "BEFORE";
export type ContentMode = "PROGRAM" | "SLIDES";
export interface ScheduleRow { id: string; ordinal: number; startMode: StartMode; prayer: Prayer | null; rel: Rel | null; offsetMin: number; fixedTime: string | null; durationMin: number; contentMode: ContentMode; programId: string | null; programNameAr: string | null; slideIds: string[]; daysMask: number; active: boolean }
export interface Detail extends ScreenRow { slides: Slide[]; groups: GroupRow[]; schedules: ScheduleRow[]; scheduleWarnings: string[]; schedulePreview: string[]; adjust: Record<Prayer, number> }

export type Act = (body: Record<string, unknown>) => Promise<Response | null>;

export function SavedContent({ detail, programs, circles, act, upload }: { detail: Detail; programs: Program[]; circles: CircleItem[]; act: Act; upload: (file: File, extra: Record<string, string>) => Promise<void> }) {
  const td = useDataText();
  const t = useT("display");
  const [addProg, setAddProg] = useState("");
  const [addGroupId, setAddGroupId] = useState("");
  const mosque = detail.kind === "MOSQUE";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
      <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center" }}>
        <Select value={addProg} onChange={(e) => setAddProg(e.target.value)} style={{ width: "auto" }} aria-label={t("selectProgram")}>
          <option value="">— {t("selectProgram")} —</option>
          {programs.map((p) => <option key={p.id} value={p.id}>{td(p.nameAr)}</option>)}
        </Select>
        <Button size="sm" disabled={!addProg} onClick={() => { void act({ action: "addProgramSlide", screenId: detail.id, programId: addProg }); setAddProg(""); }}>{t("addProgramSlide")}</Button>
        <label style={{ fontSize: ui.text.xs, color: ui.color.primary, cursor: "pointer", fontWeight: 600 }}>
          {t("addImageSlide")}
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, { target: "slide", screenId: detail.id }); }} />
        </label>
      </div>
      {/* إضافة شريحة مجموعة */}
      {detail.groups.length > 0 && (
        <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center" }}>
          <Select value={addGroupId} onChange={(e) => setAddGroupId(e.target.value)} style={{ width: "auto" }} aria-label={t("selectGroup")}>
            <option value="">— {t("selectGroup")} —</option>
            {detail.groups.map((g) => <option key={g.id} value={g.id}>{g.nameAr}</option>)}
          </Select>
          <Button size="sm" disabled={!addGroupId} onClick={() => { void act({ action: "addGroupSlide", screenId: detail.id, groupId: addGroupId }); setAddGroupId(""); }}>{t("addGroupSlide")}</Button>
        </div>
      )}
      {detail.slides.map((sl, i) => (
        <div key={sl.id} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap", fontSize: ui.text.xs }}>
          <span>{arNum(i + 1)}.</span>
          <Badge tone="neutral">{sl.kind === "PROGRAM" ? t("programSlide") : sl.kind === "GROUP" ? t("groupSlide") : t("imageSlide")}</Badge>
          <span>{td(sl.programNameAr) ?? sl.groupNameAr ?? (sl.imageUrl ? "🖼" : "")}</span>
          <Input type="number" defaultValue={sl.durationSec} style={{ width: 72 }} onBlur={(e) => { const v = Number(e.target.value); if (v && v !== sl.durationSec) void act({ action: "setSlide", slideId: sl.id, durationSec: v }); }} aria-label={t("durationSec")} />
          <Badge tone={sl.active ? "success" : "neutral"}>{sl.active ? t("activeLabel") : "—"}</Badge>
          <Button size="sm" variant="ghost" onClick={() => void act({ action: "setSlide", slideId: sl.id, active: !sl.active })}>{sl.active ? t("disable") : t("enable")}</Button>
          <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => { const ids = detail.slides.map((x) => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; void act({ action: "reorder", screenId: detail.id, orderedIds: ids }); }}>{t("moveUp")}</Button>
          <Button size="sm" variant="ghost" disabled={i === detail.slides.length - 1} onClick={() => { const ids = detail.slides.map((x) => x.id); [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; void act({ action: "reorder", screenId: detail.id, orderedIds: ids }); }}>{t("moveDown")}</Button>
        </div>
      ))}
      <GroupsSection detail={detail} circles={circles} act={act} />
      {/* المسجد جدولُه تلقائيّ؛ ومواعيده السابقة باقيةٌ في القاعدة ولا تعمل. */}
      {mosque ? detail.schedules.length > 0 && <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{fill(t("schedulesKept"), { p0: arNum(detail.schedules.length) })}</p>
        : <Schedules detail={detail} programs={programs} act={act} />}
    </div>
  );
}

// ───────────── قسم المجموعات لكل شاشة (ج-١٤) ─────────────
function GroupsSection({ detail, circles, act }: { detail: Detail; circles: CircleItem[]; act: Act }) {
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupCircles, setNewGroupCircles] = useState<string[]>([]);
  const [newGroupMin, setNewGroupMin] = useState("3");
  const tp = useT("pages");
  const t = useT("display");
  const toggleCircle = (id: string) => setNewGroupCircles(newGroupCircles.includes(id) ? newGroupCircles.filter((x) => x !== id) : [...newGroupCircles, id]);
  const create = () => {
    if (!newGroupName.trim() || newGroupCircles.length === 0) return;
    void act({ action: "createGroup", screenId: detail.id, nameAr: newGroupName, circleIds: newGroupCircles, minStudents: Number(newGroupMin) || 3 });
    setNewGroupName(""); setNewGroupCircles([]); setNewGroupMin("3");
  };
  return (
    <div style={{ borderTop: `1px solid ${ui.color.border}`, paddingTop: sp(2), marginTop: sp(2), display: "flex", flexDirection: "column", gap: sp(2) }}>
      <SectionTitle>{t("groups")}</SectionTitle>
      {detail.groups.length === 0 ? <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("noGroups")}</p> : detail.groups.map((g) => (
        <div key={g.id} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap", fontSize: ui.text.xs }}>
          <strong>{g.nameAr}</strong>
          <span style={{ color: ui.color.muted }}>({g.circleIds.length}{" "}{tp("circlesMax")}{" "}{arNum(g.minStudents)})</span>
          <Button size="sm" variant="ghost" style={{ color: ui.color.danger }} onClick={() => { if (window.confirm(fill(tp("actionNameQ"), { p0: t("deleteGroup"), p1: g.nameAr }))) void act({ action: "deleteGroup", groupId: g.id }); }}>{t("deleteGroup")}</Button>
        </div>
      ))}
      <Card style={{ padding: sp(2), display: "flex", flexDirection: "column", gap: sp(2), background: ui.color.soft }}>
        <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center" }}>
          <Input value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder={t("groupName")} style={{ width: "auto", minWidth: 160 }} aria-label={t("groupName")} />
          <label style={{ fontSize: ui.text.xs, display: "flex", alignItems: "center", gap: 4 }}>
            {t("groupMinStudents")}
            <Input type="number" value={newGroupMin} onChange={(e) => setNewGroupMin(e.target.value)} style={{ width: 56 }} aria-label={t("groupMinStudents")} />
          </label>
          <Button size="sm" disabled={!newGroupName.trim() || newGroupCircles.length === 0} onClick={create}>{t("createGroup")}</Button>
        </div>
        <div style={{ display: "flex", gap: sp(1), flexWrap: "wrap" }}>
          {circles.map((c) => (
            <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: ui.text.xs, cursor: "pointer" }}>
              <input type="checkbox" checked={newGroupCircles.includes(c.id)} onChange={() => toggleCircle(c.id)} />
              {c.nameAr}
            </label>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ───────────── قسم المواعيد لكل شاشة (§١٠) ─────────────
export const PRAYER_LABEL = { FAJR: "prayerFajr", DHUHR: "prayerDhuhr", ASR: "prayerAsr", MAGHRIB: "prayerMaghrib", ISHA: "prayerIsha" } as const;
const DAY_LABEL = ["dSun", "dMon", "dTue", "dWed", "dThu", "dFri", "dSat"] as const;
const PRAYER_ORDER: Prayer[] = ["FAJR", "DHUHR", "ASR", "MAGHRIB", "ISHA"];

// تعديلٌ يدويّ بالدقائق لكل صلاة فوق حساب أمّ القرى (§١٠)، افتراضيّه ٠.
export function PrayerAdjustForm({ adjust, screenId, act }: { adjust: Record<Prayer, number>; screenId: string; act: Act }) {
  const t = useT("display");
  const [vals, setVals] = useState<Record<Prayer, string>>({ FAJR: String(adjust.FAJR), DHUHR: String(adjust.DHUHR), ASR: String(adjust.ASR), MAGHRIB: String(adjust.MAGHRIB), ISHA: String(adjust.ISHA) });
  const save = () => {
    const out = {} as Record<Prayer, number>;
    for (const p of PRAYER_ORDER) out[p] = Number(vals[p]) || 0;
    void act({ action: "setPrayerAdjust", screenId, adjust: out });
  };
  return (
    <Card style={{ padding: sp(2), display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center", fontSize: ui.text.xs, background: ui.color.soft }}>
      <span style={{ fontWeight: 600 }}>{t("prayerAdjust")}:</span>
      {PRAYER_ORDER.map((p) => (
        <label key={p} style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {t(PRAYER_LABEL[p])}
          <Input type="number" value={vals[p]} onChange={(e) => setVals((v) => ({ ...v, [p]: e.target.value }))} style={{ width: 64 }} aria-label={t(PRAYER_LABEL[p])} />
        </label>
      ))}
      <Button size="sm" onClick={save}>{t("savePrayerAdjust")}</Button>
    </Card>
  );
}

function Schedules({ detail, programs, act }: { detail: Detail; programs: Program[]; act: Act }) {
  const td = useDataText();
  const { comma } = useFormat();
  const tp = useT("pages");
  const t = useT("display");
  const [editId, setEditId] = useState<string | null>(null);
  const [startMode, setStartMode] = useState<StartMode>("PRAYER");
  const [prayer, setPrayer] = useState<Prayer>("ASR");
  const [rel, setRel] = useState<Rel>("AFTER");
  const [offsetMin, setOffsetMin] = useState("10");
  const [fixedTime, setFixedTime] = useState("16:00");
  const [durationMin, setDurationMin] = useState("30");
  const [contentMode, setContentMode] = useState<ContentMode>("PROGRAM");
  const [programId, setProgramId] = useState("");
  const [slideSel, setSlideSel] = useState<string[]>([]);
  const [daysMask, setDaysMask] = useState(127);

  const reset = () => { setEditId(null); setStartMode("PRAYER"); setPrayer("ASR"); setRel("AFTER"); setOffsetMin("10"); setFixedTime("16:00"); setDurationMin("30"); setContentMode("PROGRAM"); setProgramId(""); setSlideSel([]); setDaysMask(127); };

  const loadForEdit = (sc: ScheduleRow) => {
    setEditId(sc.id); setStartMode(sc.startMode); if (sc.prayer) setPrayer(sc.prayer); if (sc.rel) setRel(sc.rel);
    setOffsetMin(String(sc.offsetMin)); setFixedTime(sc.fixedTime ?? "16:00"); setDurationMin(String(sc.durationMin));
    setContentMode(sc.contentMode); setProgramId(sc.programId ?? ""); setSlideSel(sc.slideIds); setDaysMask(sc.daysMask);
  };

  const submit = async () => {
    const input: Record<string, unknown> = { startMode, durationMin: Number(durationMin), contentMode, daysMask };
    if (startMode === "PRAYER") { input.prayer = prayer; input.rel = rel; input.offsetMin = Number(offsetMin); }
    else { input.fixedTime = fixedTime; }
    if (contentMode === "PROGRAM") input.programId = programId; else input.slideIds = slideSel;
    const body = editId ? { action: "setSchedule", scheduleId: editId, input } : { action: "addSchedule", screenId: detail.id, input };
    const res = await act(body);
    if (res) reset();
  };

  const toggleSlide = (id: string) => setSlideSel((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleDay = (bit: number) => setDaysMask((m) => (m & (1 << bit) ? m & ~(1 << bit) : m | (1 << bit)));
  const move = (i: number, dir: -1 | 1) => { const ids = detail.schedules.map((x) => x.id); const j = i + dir; if (j < 0 || j >= ids.length) return; [ids[j], ids[i]] = [ids[i], ids[j]]; void act({ action: "reorderSchedules", screenId: detail.id, orderedIds: ids }); };

  const startLabel = (sc: ScheduleRow) => sc.startMode === "PRAYER" && sc.prayer && sc.rel ? fill(tp("relOffset"), { p0: t(sc.rel === "AFTER" ? "relAfter" : "relBefore"), p1: t(PRAYER_LABEL[sc.prayer]), p2: arNum(sc.offsetMin) }) : (sc.fixedTime ?? "");
  const contentLabel = (sc: ScheduleRow) => sc.contentMode === "PROGRAM" ? (sc.programNameAr ?? t("contentProgram")) : `${t("contentSlides")} (${arNum(sc.slideIds.length)})`;
  const daysLabel = (mask: number) => mask === 127 ? t("allDays") : DAY_LABEL.filter((_, bit) => mask & (1 << bit)).map((k) => t(k)).join(comma);

  return (
    <div style={{ borderTop: `1px solid ${ui.color.border}`, paddingTop: sp(2), marginTop: sp(2), display: "flex", flexDirection: "column", gap: sp(2) }}>
      <SectionTitle>{t("schedules")}</SectionTitle>

      {detail.scheduleWarnings.length > 0 && (
        <div style={{ fontSize: ui.text.xs, color: ui.color.danger }}>
          {detail.scheduleWarnings.map((w, i) => <div key={i}>⚠ {arNum(w)}</div>)}
        </div>
      )}

      {detail.schedulePreview.length > 0 && (
        <div style={{ fontSize: ui.text.xs, color: ui.color.muted, background: ui.color.soft, padding: sp(2), borderRadius: ui.radius.md }}>
          <strong>{t("todayPreview")}:</strong>
          {detail.schedulePreview.map((p, i) => <div key={i}>{arNum(p)}</div>)}
        </div>
      )}

      {detail.schedules.length === 0 ? <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("noSchedules")}</p> : detail.schedules.map((sc, i) => (
        <div key={sc.id} style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap", fontSize: ui.text.xs }}>
          <span>{arNum(i + 1)}.</span>
          <span style={{ fontWeight: 600 }}>{startLabel(sc)} · {arNum(sc.durationMin)}{tp("minDot")}{" "}{contentLabel(sc)}</span>
          <Badge tone="neutral">{daysLabel(sc.daysMask)}</Badge>
          <Badge tone={sc.active ? "success" : "neutral"}>{sc.active ? t("activeLabel") : "—"}</Badge>
          <Button size="sm" variant="ghost" onClick={() => loadForEdit(sc)}>{t("editSchedule")}</Button>
          <Button size="sm" variant="ghost" onClick={() => void act({ action: "setSchedule", scheduleId: sc.id, input: { active: !sc.active } })}>{sc.active ? t("disable") : t("enable")}</Button>
          <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)}>{t("moveUp")}</Button>
          <Button size="sm" variant="ghost" disabled={i === detail.schedules.length - 1} onClick={() => move(i, 1)}>{t("moveDown")}</Button>
          <Button size="sm" variant="ghost" style={{ color: ui.color.danger }} onClick={() => { if (window.confirm(t("deleteScheduleConfirm"))) void act({ action: "deleteSchedule", scheduleId: sc.id }); }}>{t("delete")}</Button>
        </div>
      ))}

      {/* نموذج إضافة/تعديل موعد */}
      <Card style={{ padding: sp(2), display: "flex", flexDirection: "column", gap: sp(2), background: ui.color.soft }}>
        <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center", fontSize: ui.text.xs }}>
          <Select value={startMode} onChange={(e) => setStartMode(e.target.value as StartMode)} style={{ width: "auto" }} aria-label={t("startMode")}>
            <option value="PRAYER">{t("startPrayer")}</option>
            <option value="FIXED">{t("startFixed")}</option>
          </Select>
          {startMode === "PRAYER" ? (
            <>
              <Select value={rel} onChange={(e) => setRel(e.target.value as Rel)} style={{ width: "auto" }} aria-label={t("startMode")}>
                <option value="AFTER">{t("relAfter")}</option>
                <option value="BEFORE">{t("relBefore")}</option>
              </Select>
              <Select value={prayer} onChange={(e) => setPrayer(e.target.value as Prayer)} style={{ width: "auto" }} aria-label={t("startPrayer")}>
                {(Object.keys(PRAYER_LABEL) as Prayer[]).map((p) => <option key={p} value={p}>{t(PRAYER_LABEL[p])}</option>)}
              </Select>
              <Input type="number" value={offsetMin} onChange={(e) => setOffsetMin(e.target.value)} style={{ width: 90 }} aria-label={t("offsetMin")} placeholder={t("offsetMin")} />
            </>
          ) : (
            <Input value={fixedTime} onChange={(e) => setFixedTime(e.target.value)} style={{ width: 100 }} aria-label={t("fixedTime")} placeholder="HH:MM" />
          )}
          <Input type="number" value={durationMin} onChange={(e) => setDurationMin(e.target.value)} style={{ width: 90 }} aria-label={t("durationMin")} placeholder={t("durationMin")} />
        </div>

        <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center", fontSize: ui.text.xs }}>
          <Select value={contentMode} onChange={(e) => setContentMode(e.target.value as ContentMode)} style={{ width: "auto" }} aria-label={t("content")}>
            <option value="PROGRAM">{t("contentProgram")}</option>
            <option value="SLIDES">{t("contentSlides")}</option>
          </Select>
          {contentMode === "PROGRAM" ? (
            <Select value={programId} onChange={(e) => setProgramId(e.target.value)} style={{ width: "auto" }} aria-label={t("contentProgram")}>
              <option value="">— {t("selectProgram")} —</option>
              {programs.map((p) => <option key={p.id} value={p.id}>{td(p.nameAr)}</option>)}
            </Select>
          ) : (
            <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap" }}>
              {detail.slides.length === 0 ? <span style={{ color: ui.color.muted }}>{t("noScreens")}</span> : detail.slides.map((sl) => (
                <label key={sl.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <input type="checkbox" checked={slideSel.includes(sl.id)} onChange={() => toggleSlide(sl.id)} />
                  {td(sl.programNameAr) ?? (sl.imageUrl ? "🖼" : "—")}
                </label>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", alignItems: "center", fontSize: ui.text.xs }}>
          <span>{t("days")}:</span>
          {DAY_LABEL.map((k, bit) => (
            <label key={k} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={!!(daysMask & (1 << bit))} onChange={() => toggleDay(bit)} />
              {t(k)}
            </label>
          ))}
        </div>

        <div style={{ display: "flex", gap: sp(2), alignItems: "center" }}>
          <Button size="sm" onClick={() => void submit()}>{editId ? t("saveSchedule") : t("addSchedule")}</Button>
          {editId && <Button size="sm" variant="ghost" onClick={reset}>{t("cancelEdit")}</Button>}
        </div>
      </Card>
    </div>
  );
}
