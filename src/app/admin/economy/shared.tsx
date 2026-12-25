"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Input, Select, Field, ui, sp } from "@/components/ui";
import type { EconomyKey } from "@/i18n/ar/economy";
import { useT } from "@/i18n/useT";

export type GrantSource = "AUTO" | "TEACHER" | "ADMIN";
export type LimitPeriod = "DAY" | "WEEK" | "NONE";
export type EventType =
  | "ATTENDANCE" | "HIZB_EXAM_PASS"
  | "STAGE_EXAM_PASS" | "DAILY_HARVEST" | "PROMOTION" | "QAIDAH_COMPLETE"
  | "ATTENDANCE_PRESENT" | "ATTENDANCE_LATE" | "ATTENDANCE_ABSENT" | "ATTENDANCE_LEFT_NO_PERMISSION"
  | "HIFZ_DONE" | "HIFZ_MISSED" | "TARSEEKH_DONE" | "TARSEEKH_MISSED" | "MURAJAAH_DONE" | "MURAJAAH_MISSED"
  | "HIFZ_EXTRA" | "TARSEEKH_EXTRA" | "MURAJAAH_EXTRA";

export interface Item {
  id: string;
  nameAr: string;
  value: number;
  grantSource: GrantSource;
  limitCount: number | null;
  limitPeriod: LimitPeriod;
  active: boolean;
  eventType: EventType | null;
}

export const SOURCE_KEY: Record<GrantSource, EconomyKey> = {
  AUTO: "sourceAuto",
  TEACHER: "sourceTeacher",
  ADMIN: "sourceAdmin",
};
export const PERIOD_KEY: Record<LimitPeriod, EconomyKey> = { DAY: "periodDay", WEEK: "periodWeek", NONE: "periodNone" };
// أنواع الأحداث للربط التلقائيّ (م٦أ-٢ + م ب). «حضور» العام خامدٌ — استعمل الحالات المفصّلة.
export const EVENT_KEY: Record<EventType, EconomyKey> = {
  ATTENDANCE: "eventAttendance",
  HIZB_EXAM_PASS: "eventHizbExamPass",
  STAGE_EXAM_PASS: "eventStageExamPass",
  DAILY_HARVEST: "eventDailyHarvest",
  PROMOTION: "eventPromotion",
  QAIDAH_COMPLETE: "eventQaidahComplete",
  ATTENDANCE_PRESENT: "eventAttendancePresent",
  ATTENDANCE_LATE: "eventAttendanceLate",
  ATTENDANCE_ABSENT: "eventAttendanceAbsent",
  ATTENDANCE_LEFT_NO_PERMISSION: "eventAttendanceLeftNoPermission",
  HIFZ_DONE: "eventHifzDone",
  HIFZ_MISSED: "eventHifzMissed",
  TARSEEKH_DONE: "eventTarseekhDone",
  TARSEEKH_MISSED: "eventTarseekhMissed",
  MURAJAAH_DONE: "eventMurajaahDone",
  MURAJAAH_MISSED: "eventMurajaahMissed",
  HIFZ_EXTRA: "eventHifzExtra",
  TARSEEKH_EXTRA: "eventTarseekhExtra",
  MURAJAAH_EXTRA: "eventMurajaahExtra",
};

/** حلّت محلّها نقاط الحصاد (PointsValues)، فلا يُربط بها بندٌ جديد. */
const RETIRED = new Set<EventType>(["HIZB_EXAM_PASS", "DAILY_HARVEST", "PROMOTION"]);

const EMPTY = { id: "", nameAr: "", value: "", grantSource: "TEACHER" as GrantSource, limitPeriod: "NONE" as LimitPeriod, limitCount: "", eventType: "ATTENDANCE" as EventType };

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export const LIST = "/admin/economy";

/** يحوّل بندًا موجودًا (تعديل) إلى قيم النموذج النصّية. */
export function itemToForm(item: Item): typeof EMPTY {
  return {
    id: item.id, nameAr: item.nameAr, value: String(item.value),
    grantSource: item.grantSource, limitPeriod: item.limitPeriod,
    limitCount: item.limitCount == null ? "" : String(item.limitCount),
    eventType: item.eventType ?? "ATTENDANCE",
  };
}

/**
 * نموذج بند النقاط — يخدم الإضافة (initial=null) والتعديل (initial=البند). نفس API ونفس
 * التحقّق تمامًا (POST/PATCH على /api/admin/economy)؛ بعد الحفظ يعود للقائمة.
 */
export function EconomyForm({ initial }: { initial: Item | null }) {
  const t = useT("economy");
  const router = useRouter();
  const [form, setForm] = useState<typeof EMPTY>(initial ? itemToForm(initial) : EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const tok = await token();
    if (!tok) return;
    setSaving(true); setErr(null);
    const body = {
      ...(form.id ? { id: form.id } : {}),
      nameAr: form.nameAr.trim(),
      value: Number(form.value),
      grantSource: form.grantSource,
      limitPeriod: form.limitPeriod,
      limitCount: form.limitPeriod === "NONE" ? null : Number(form.limitCount),
      // نوع الحدث يُرسَل لبنود AUTO فقط (م٦أ-٢).
      eventType: form.grantSource === "AUTO" ? form.eventType : null,
    };
    const res = await fetch("/api/admin/economy", {
      method: form.id ? "PATCH" : "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    });
    if (res.ok) { router.push(LIST); }
    else { const j = (await res.json().catch(() => ({}))) as { error?: string }; setErr(j.error ?? t("errSave")); setSaving(false); }
  }

  return (
    <section style={{ background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, padding: sp(4), maxWidth: 720 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: sp(3) }}>
        <Field label={t("fieldName")}><Input value={form.nameAr} onChange={(e) => setForm((f) => ({ ...f, nameAr: e.target.value }))} placeholder={t("fieldNamePlaceholder")} /></Field>
        <Field label={t("fieldValue")}><Input type="number" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))} placeholder={t("fieldValuePlaceholder")} /></Field>
        <Field label={t("fieldSource")}>
          <Select value={form.grantSource} onChange={(e) => setForm((f) => ({ ...f, grantSource: e.target.value as GrantSource }))}>
            <option value="TEACHER">{t(SOURCE_KEY.TEACHER)}</option>
            <option value="ADMIN">{t(SOURCE_KEY.ADMIN)}</option>
            <option value="AUTO">{t(SOURCE_KEY.AUTO)}</option>
          </Select>
        </Field>
        <Field label={t("fieldPeriod")}>
          <Select value={form.limitPeriod} onChange={(e) => setForm((f) => ({ ...f, limitPeriod: e.target.value as LimitPeriod }))}>
            <option value="NONE">{t(PERIOD_KEY.NONE)}</option>
            <option value="DAY">{t(PERIOD_KEY.DAY)}</option>
            <option value="WEEK">{t(PERIOD_KEY.WEEK)}</option>
          </Select>
        </Field>
        {form.limitPeriod !== "NONE" && (
          <Field label={t("fieldLimitCount")}><Input type="number" value={form.limitCount} onChange={(e) => setForm((f) => ({ ...f, limitCount: e.target.value }))} placeholder={t("fieldLimitCountPlaceholder")} /></Field>
        )}
        {form.grantSource === "AUTO" && (
          <Field label={t("fieldEvent")}>
            <Select value={form.eventType} onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value as EventType }))}>
              {(Object.keys(EVENT_KEY) as EventType[]).filter((k) => !RETIRED.has(k) || k === form.eventType).map((k) => (
                <option key={k} value={k}>{t(EVENT_KEY[k])}</option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      <div style={{ display: "flex", gap: sp(2), marginTop: sp(3) }}>
        <Button onClick={() => void save()} disabled={saving}>{saving ? t("saving") : form.id ? t("saveEdit") : t("add")}</Button>
        <Button variant="ghost" onClick={() => router.push(LIST)}>{t("cancel")}</Button>
      </div>
    </section>
  );
}
