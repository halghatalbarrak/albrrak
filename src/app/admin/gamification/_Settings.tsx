"use client";

import { BadgeIcon } from "@/components/BadgeIcon";
import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useState } from "react";

import { Badge, Button, Card, Input, Skeleton, sp, ui } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { num } from "@/lib/ui-format";

interface BadgeDef { id: string; kind: string; threshold: number | null; nameAr: string; descAr: string; emoji: string | null; active: boolean }
interface Template { kind: string; textAr: string; active: boolean }
interface Payload { badges: BadgeDef[]; templates: Template[] }

const VARS: Record<string, string[]> = { STREAK_AT_RISK: ["days"], FIRST_STEP: [], BADGE_NEAR: ["remaining", "badge"], STATION_PROGRESS: ["done", "total", "station"] };
const title: React.CSSProperties = { fontSize: ui.text.base, fontWeight: 700, margin: `${sp(5)} 0 ${sp(2)}` };
const card: React.CSSProperties = { padding: sp(3), marginBottom: sp(2), display: "flex", flexDirection: "column", gap: sp(2) };
const line: React.CSSProperties = { display: "flex", alignItems: "center", gap: sp(2), flexWrap: "wrap" };

/** إعدادات الأوسمة ورسائل التحفيز، كما كانت. الرمز البرمجيّ لا يُعرض، والمتغيّرات تُكتب بأسمائها. */
export function GamificationSettings() {
  const td = useDataText();
  const t = useT("gamification");
  const locale = useLocale();
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [badgeDraft, setBadgeDraft] = useState<Record<string, Partial<BadgeDef>>>({});
  const [tplDraft, setTplDraft] = useState<Record<string, string>>({});

  // {days} في المحفوظ ⟷ {الأيام} في الشاشة.
  const swap = (text: string, kind: string, toScreen: boolean) =>
    (VARS[kind] ?? []).reduce((x, v) => (toScreen ? x.replaceAll(`{${v}}`, `{${t(`v${v}`)}}`) : x.replaceAll(`{${t(`v${v}`)}}`, `{${v}}`)), text);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await apiFetch("/api/admin/gamification").catch(() => null);
    if (!res?.ok) { setFailed(true); return; }
    setData((await res.json()) as Payload);
    setBadgeDraft({}); setTplDraft({});
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function post(body: object) {
    setMsg(null);
    const res = await apiFetch("/api/admin/gamification", { method: "POST", body }).catch(() => null);
    if (res?.ok) { setMsg({ ok: true, text: t("savedMsg") }); await load(); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setMsg({ ok: false, text: j?.error ?? t("failed") });
  }

  if (failed) return <p className={m.error}>{t("journeyErrLoad")} <button type="button" className={m.btn} onClick={() => void load()}>{t("journeyRetry")}</button></p>;
  if (!data) return <Skeleton height={320} />;
  const state = (active: boolean) => <Badge tone={active ? "success" : "neutral"}>{t(active ? "colActive" : "notActive")}</Badge>;
  const toggle = (active: boolean, body: object) => <Button type="button" size="sm" variant="ghost" onClick={() => void post({ ...body, patch: { active: !active } })}>{t(active ? "disableBtn" : "enableBtn")}</Button>;

  return (
    <section data-testid="gami-settings-panel">
      {msg && <p role="status" style={{ color: msg.ok ? ui.color.success : ui.color.danger, fontSize: ui.text.xs }}>{msg.text}</p>}
      <h2 style={title}>{t("adminBadges")}</h2>
      {data.badges.map((b) => {
        const d = badgeDraft[b.id] ?? {};
        const nameAr = d.nameAr ?? b.nameAr, descAr = d.descAr ?? b.descAr;
        const threshold = d.threshold !== undefined ? d.threshold : b.threshold;
        const edit = (patch: Partial<BadgeDef>) => setBadgeDraft((p) => ({ ...p, [b.id]: { ...p[b.id], ...patch } }));
        return (
          <Card key={b.id} style={card}>
            <div style={line}>
              <BadgeIcon badge={b} size={64} alt={td(b.nameAr)} />
              <strong>{td(b.nameAr)}</strong>
              {state(b.active)}
              {toggle(b.active, { action: "badge", id: b.id })}
            </div>
            <Input value={nameAr} onChange={(e) => edit({ nameAr: e.target.value })} aria-label={t("colBadge")} />
            <Input value={descAr} onChange={(e) => edit({ descAr: e.target.value })} aria-label={t("colCondition")} />
            {(b.kind === "STREAK_DAYS" || b.kind === "FACES_HEARD_NO_ERROR") && (
              <div style={line}>
                <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("colThreshold")}</span>
                <Input type="number" style={{ width: 96 }} value={threshold ?? ""} onChange={(e) => edit({ threshold: e.target.value ? Number(e.target.value) : null })} aria-label={t("colThreshold")} />
                <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>({num(b.threshold ?? 0, locale)})</span>
              </div>
            )}
            <div><Button type="button" size="sm" disabled={!badgeDraft[b.id]} onClick={() => void post({ action: "badge", id: b.id, patch: { nameAr, descAr, ...(threshold !== b.threshold ? { threshold } : {}) } })}>{t("saveBtn")}</Button></div>
          </Card>
        );
      })}

      <h2 style={title}>{t("adminTemplates")}</h2>
      {data.templates.map((tpl) => {
        const saved = swap(tpl.textAr, tpl.kind, true), text = tplDraft[tpl.kind] ?? saved, vars = VARS[tpl.kind] ?? [];
        return (
          <Card key={tpl.kind} style={card}>
            <div style={line}>
              <strong>{t(`k${tpl.kind}`)}</strong>
              {state(tpl.active)}
              {toggle(tpl.active, { action: "template", kind: tpl.kind })}
            </div>
            {vars.length > 0 && <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{t("varsHint")}: {vars.map((v) => `{${t(`v${v}`)}}`).join(" · ")}</span>}
            <Input value={text} onChange={(e) => setTplDraft((p) => ({ ...p, [tpl.kind]: e.target.value }))} aria-label={t("colText")} />
            <div><Button type="button" size="sm" disabled={text === saved} onClick={() => void post({ action: "template", kind: tpl.kind, patch: { textAr: swap(text, tpl.kind, false) } })}>{t("saveBtn")}</Button></div>
          </Card>
        );
      })}
    </section>
  );
}
