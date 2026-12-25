"use client";

import { useEffect, useId, useState } from "react";

import type { MushafMap } from "@/server/muddakir-position";
import { apiFetch } from "@/lib/api-fetch";
import { toLatinDigits } from "@/lib/digits";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";
import { isWhole, memorizationOrder, pagesOf, remainingFaces, sharedFaces, toRanges, type FaceRange } from "@/lib/muddakir";
import { Button, Input, Select, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMuddakirText } from "@/i18n/useMuddakirText";

// اختيار محفوظ الحافظ وبداية جديده — مشتركٌ بين «تعديل موضع الحافظ» والإضافة والإلحاق.

/** طرف نطاق: رقم الوجه كما كُتب، وهل جاء من اختيار سورةٍ يشاركها وجهها سورةٌ أخرى. */
interface End { text: string; partial: boolean; surah?: number }
interface Row { id: number; from: End; to: End }

export interface PositionDraft {
  fromNas: boolean;
  rows: Row[];
  /** قرار المدير في كلّ وجهٍ مشترك. */
  shared: Record<number, boolean>;
  /** null = تلقائيّ: أوّل غير محفوظٍ في الاتجاه. */
  start: string | null;
}

export const muted: React.CSSProperties = { margin: 0, color: ui.color.muted, fontSize: ui.text.xs, lineHeight: 1.7 };
const toDigits = (s: string) => toLatinDigits(s).replace(/\D/g, "").slice(0, 3);
const shown = (text: string) => (text ? arNum(Number(text)) : "");
const isFace = (n: number) => n >= 1 && n <= 604;
const plain = (n: number): End => ({ text: String(n), partial: false });

let nextId = 0;
const row = (from: End, to: End): Row => ({ id: ++nextId, from, to });

export function newDraft(ranges: readonly FaceRange[] = [], fromNas = false, start: number | null = null, map?: MushafMap): PositionDraft {
  // ما قُرّر من قبلُ مقرَّر: لا يُسأل عنه المدير ثانيةً عند فتح النافذة.
  const done = new Set(pagesOf(ranges));
  const shared = Object.fromEntries((map ? sharedFaces(map.faces, done) : []).map((p) => [p, done.has(p)]));
  return { fromNas, rows: ranges.map(([a, b]) => row(plain(a), plain(b))), shared, start: start === null ? null : String(start) };
}

export interface PositionChoice {
  done: Set<number>;
  ranges: FaceRange[];
  left: number[];
  page: number | null;
  /** الأوجه المشتركة التي يقرّرها المدير. */
  shared: number[];
  /** مفتاح نصّه في قاموس المُدَّكِر. */
  problem: string | null;
}

export function resolveDraft(map: MushafMap, d: PositionDraft): PositionChoice {
  const badRow = d.rows.some((r) => !rowRange(r));
  const base = new Set(pagesOf(d.rows.flatMap((r) => { const x = rowRange(r); return x ? [x] : []; })));
  const picked = d.rows.flatMap((r) => [r.from, r.to]).filter((e) => e.partial).map((e) => Number(e.text));
  const typed = d.start === null ? null : Number(d.start);
  const shared = sharedFaces(map.faces, base, picked).filter((p) => p !== typed);
  const done = new Set(base);
  for (const p of shared) { if (d.shared[p]) done.add(p); else done.delete(p); }
  const page = typed ?? remainingFaces(map.stages, d.fromNas, new Set(), null).find((p) => !done.has(p)) ?? null;
  const problem = badRow ? "rangeInvalid"
    : shared.some((p) => d.shared[p] === undefined) ? "sharedPick"
      : page === null || !isFace(page) ? "positionRange"
        : done.has(page) ? "startTaken" : null;
  const ranges = toRanges([...done].sort((a, b) => a - b));
  return { done, ranges, left: page !== null && isFace(page) ? remainingFaces(map.stages, d.fromNas, done, page) : [], page, shared, problem };
}
const rowRange = (r: Row): FaceRange | null => {
  const a = Number(r.from.text), b = Number(r.to.text);
  return isFace(a) && isFace(b) && a <= b ? [a, b] : null;
};

export const stageOf = (map: MushafMap, p: number): number => map.stages.find((s) => p >= s.startPage && p <= s.endPage)?.stage ?? 1;
export const directionKey = (nas: boolean) => (nas ? "fromNas" : "fromBaqarah");

/** «الأوجه 509–517 · محمد 20 – الحجرات 18». */
export function useDescribeSpan(): (map: MushafMap, from: number, to: number) => string {
  const { faceSpan } = useMuddakirText();
  const { formatAyah } = useFormat();
  return (map, from, to) => {
    const a = map.faces.find((f) => f.page === from), b = map.faces.find((f) => f.page === to);
    return a && b ? `${faceSpan(from, to)} · ${formatAyah(a.fromSurah, a.fromAyah, b.toSurah, b.toAyah)}` : faceSpan(from, to);
  };
}

/** المصحف وحده، للشاشات التي لا حافظ فيها بعد. */
export function useMushafMap(enabled: boolean): { map: MushafMap | null; failed: boolean } {
  const [map, setMap] = useState<MushafMap | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled || map) return;
    let live = true;
    void apiFetch("/api/muddakir/position?map=1").then(async (res) => {
      if (!res.ok) throw new Error();
      const j = (await res.json()) as MushafMap;
      if (live) { setMap(j); setFailed(false); }
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [enabled, map]);
  return { map, failed };
}

const card: React.CSSProperties = { border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md, padding: sp(3), display: "flex", flexDirection: "column", gap: sp(2) };
const heading: React.CSSProperties = { margin: 0, fontWeight: 700 };

/** سورةٌ أو رقم وجه. اختيار السورة يملأ وجهها: أوّلَه في «من» وآخرَه في «إلى». */
function EndPicker({ map, label, value, edge, onChange }: { map: MushafMap; label: string; value: End; edge: "from" | "to"; onChange: (e: End) => void }) {
  const { surahName } = useFormat();
  const t = useT("muddakir");
  const pick = (surah: number) => {
    const f = edge === "from" ? map.faces.find((x) => x.toSurah >= surah) : map.faces.findLast((x) => x.fromSurah <= surah);
    if (!f) return;
    onChange({ text: String(f.page), partial: edge === "from" ? f.fromSurah < surah : f.toSurah > surah, surah });
  };
  // السورة المختارة، أو سورة الوجه المكتوب إن كانت وحدها فيه.
  const at = map.faces.find((x) => String(x.page) === value.text);
  const current = value.surah ?? (at && at.fromSurah === at.toSurah ? at.fromSurah : "");
  return (
    <div role="group" aria-label={label} style={{ display: "grid", gridTemplateColumns: "2.5rem 1fr 5rem", gap: sp(2), alignItems: "center" }}>
      <span style={{ fontWeight: 600, fontSize: ui.text.xs }}>{label}</span>
      <Select value={current} aria-label={`${label}: ${t("rangeSurah")}`} onChange={(e) => pick(Number(e.target.value))} style={{ minWidth: 0 }}>
        <option value="">{t("rangeSurah")}</option>
        {Array.from({ length: 114 }, (_, i) => i + 1).map((s) => <option key={s} value={s}>{surahName(s)}</option>)}
      </Select>
      <Input inputMode="numeric" aria-label={`${label}: ${t("rangeFace")}`} placeholder={t("rangeFace")} value={shown(value.text)} onChange={(e) => onChange({ text: toDigits(e.target.value), partial: false })} style={{ minWidth: 0 }} />
    </div>
  );
}

export function PositionEditor({ map, draft, onChange }: { map: MushafMap; draft: PositionDraft; onChange: (d: PositionDraft) => void }) {
  const describeSpan = useDescribeSpan();
  const t = useT("muddakir");
  const { juzLabel, stageLabel } = useMuddakirText();
  const id = useId();
  const choice = resolveDraft(map, draft);
  const set = (p: Partial<PositionDraft>) => onChange({ ...draft, ...p });
  // إن دخلت البدايةُ في المحفوظ بتعديل نطاقاته عادت تلقائيّة: أوّل وجهٍ غير محفوظ.
  const setRows = (rows: Row[]) => {
    const start = Number(draft.start);
    const taken = rows.some((r) => { const x = rowRange(r); return !!x && start >= x[0] && start <= x[1]; });
    set({ rows, start: taken ? null : draft.start });
  };
  const setRow = (rowId: number, p: Partial<Row>) => setRows(draft.rows.map((r) => (r.id === rowId ? { ...r, ...p } : r)));
  const add = (r: Row) => setRows([...draft.rows, r]);
  const shortcut = (v: string) => {
    const [kind, n] = v.split(":");
    const b = kind === "stage" ? map.stages.find((s) => s.stage === Number(n)) : map.juz.find((j) => j.juz === Number(n));
    if (b) add(row(plain(b.startPage), plain(b.endPage)));
  };
  const startText = draft.start ?? (choice.page === null ? "" : String(choice.page));
  const fillBefore = () => {
    const order = memorizationOrder(map.stages, draft.fromNas), at = order.indexOf(Number(startText));
    const before = toRanges(order.slice(0, Math.max(0, at)).sort((a, b) => a - b));
    set({ rows: before.map(([a, b]) => row(plain(a), plain(b))), start: startText });
  };

  return (
    <>
      <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
        <legend style={muted}>{t("direction")}</legend>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: sp(2) }}>
          {[false, true].map((nas) => (
            <label key={String(nas)} style={{ display: "flex", gap: sp(2), alignItems: "center", minHeight: 48, padding: sp(2), borderRadius: ui.radius.md, cursor: "pointer", border: `1px solid ${draft.fromNas === nas ? ui.color.primary : ui.color.border}` }}>
              <input type="radio" name={`${id}-direction`} checked={draft.fromNas === nas} onChange={() => set({ fromNas: nas, start: null })} style={{ width: 20, height: 20, flexShrink: 0 }} />
              <span>{t(directionKey(nas))}</span>
            </label>
          ))}
        </div>
        <p style={muted}>{t(draft.fromNas ? "fromNasHint" : "fromBaqarahHint")}</p>
      </fieldset>

      <section style={card} aria-label={t("memorizedBefore")}>
        <p style={heading}>{t("memorizedBefore")}</p>
        <p style={muted}>{t("memorizedHint")}</p>
        {!draft.rows.length && <p style={muted}>{t("memorizedNone")}</p>}
        {draft.rows.map((r) => {
          const x = rowRange(r);
          return (
            <div key={r.id} data-testid="memorized-range" style={{ ...card, background: ui.color.soft }}>
              <EndPicker map={map} label={t("rangeFrom")} edge="from" value={r.from} onChange={(from) => setRow(r.id, { from })} />
              <EndPicker map={map} label={t("rangeTo")} edge="to" value={r.to} onChange={(to) => setRow(r.id, { to })} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: sp(2) }}>
                <span style={{ fontSize: ui.text.xs, lineHeight: 1.7, color: x || !r.from.text || !r.to.text ? ui.color.text : ui.color.danger }}>{x ? describeSpan(map, ...x) : r.from.text && r.to.text ? t("rangeInvalid") : ""}</span>
                <Button type="button" size="sm" variant="ghost" aria-label={t("rangeRemove")} onClick={() => setRows(draft.rows.filter((y) => y.id !== r.id))} style={{ minWidth: 44, minHeight: 44 }}>×</Button>
              </div>
            </div>
          );
        })}
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: sp(2) }}>
          <Button type="button" size="sm" variant="ghost" onClick={() => add(row({ text: "", partial: false }, { text: "", partial: false }))} style={{ minHeight: 44 }}>+ {t("rangeAdd")}</Button>
          <Select value="" aria-label={t("rangeShortcut")} onChange={(e) => shortcut(e.target.value)} style={{ minWidth: 0 }}>
            <option value="">{t("rangeShortcut")}</option>
            <optgroup label={t("rangeStages")}>{map.stages.map((s) => <option key={s.stage} value={`stage:${s.stage}`}>{stageLabel(s.stage)}</option>)}</optgroup>
            <optgroup label={t("rangeJuzs")}>{map.juz.map((j) => <option key={j.juz} value={`juz:${j.juz}`}>{juzLabel(j.juz)}</option>)}</optgroup>
          </Select>
        </div>
      </section>

      {choice.shared.length > 0 && (
        <section style={{ ...card, borderColor: ui.color.warning }} aria-label={t("sharedTitle")}>
          <p style={heading}>{t("sharedTitle")}</p>
          {choice.shared.map((p) => (
            <fieldset key={p} data-testid={`shared-${p}`} style={{ border: 0, margin: 0, padding: 0 }}>
              <legend style={{ fontSize: ui.text.xs, lineHeight: 1.7 }}>{describeSpan(map, p, p)}</legend>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: sp(2) }}>
                {[true, false].map((yes) => (
                  <label key={String(yes)} style={{ display: "flex", gap: sp(2), alignItems: "center", minHeight: 44, padding: `0 ${sp(2)}`, borderRadius: ui.radius.md, cursor: "pointer", border: `1px solid ${draft.shared[p] === yes ? ui.color.primary : ui.color.border}` }}>
                    <input type="radio" name={`${id}-shared-${p}`} checked={draft.shared[p] === yes} onChange={() => set({ shared: { ...draft.shared, [p]: yes } })} style={{ width: 20, height: 20, flexShrink: 0 }} />
                    <span>{t(yes ? "faceMemorized" : "faceNotMemorized")}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </section>
      )}

      <section style={card} aria-label={t("startFrom")}>
        <p style={heading}>{t("startFrom")}</p>
        <EndPicker map={map} label={t("rangeFrom")} edge="from" value={{ text: startText, partial: false }} onChange={(e) => set({ start: e.text })} />
        {choice.page !== null && isFace(choice.page) && <p data-testid="position-new" aria-live="polite" style={{ ...muted, color: ui.color.text }}>{describeSpan(map, choice.page, choice.page)} · {stageLabel(stageOf(map, choice.page))}</p>}
        <Button type="button" size="sm" variant="ghost" disabled={!isFace(Number(startText))} onClick={fillBefore} style={{ minHeight: 44 }}>{t("rangeBefore")}</Button>
      </section>
      {choice.problem && <p role="status" style={{ ...muted, color: ui.color.danger }}>{t(choice.problem)}</p>}
    </>
  );
}

/** الخلاصة قبل الحفظ: المحفوظ، ثمّ الباقي مرتّباً كما سيأتي الحافظ. */
export function PositionSummary({ map, choice }: { map: MushafMap; choice: PositionChoice }) {
  const { comma } = useFormat();
  const describeSpan = useDescribeSpan();
  const t = useT("muddakir");
  const { faceCount, stageLabel } = useMuddakirText();
  // الباقي نطاقاتٌ، تُقطع عند حدّ المرحلة ليظهر الانتقال.
  const left = toRanges(choice.left).flatMap(([a, b]) => map.stages.filter((s) => s.endPage >= a && s.startPage <= b).map((s) => ({ stage: s, from: Math.max(a, s.startPage), to: Math.min(b, s.endPage) })));
  const whole = map.stages.filter((s) => isWhole(s, choice.done));
  const line: React.CSSProperties = { lineHeight: 1.8 };
  return (
    <>
      <div data-testid="position-done">
        <p style={heading}>{t("positionDone")} ({faceCount(choice.done.size)})</p>
        <ul style={{ margin: 0, paddingInlineStart: sp(5) }}>
          {!choice.ranges.length && <li style={line}>{t("positionNothing")}</li>}
          {choice.ranges.map(([a, b]) => <li key={a} style={line}>{describeSpan(map, a, b)}</li>)}
        </ul>
        {whole.length > 0 && <p style={muted}>{whole.map((s) => `${stageLabel(s.stage)} ${t("positionWhole")}`).join(comma)}</p>}
      </div>
      <div data-testid="position-left">
        <p style={heading}>{t("positionLeft")} ({faceCount(choice.left.length)})</p>
        <ol style={{ margin: 0, paddingInlineStart: sp(5), listStyleType: "arabic-indic" }}>
          {left.map((x) => <li key={x.from} style={line}><strong>{stageLabel(x.stage.stage)}</strong>{x.from === x.stage.startPage && x.to === x.stage.endPage ? ` ${t("positionWhole")}` : ""}: {describeSpan(map, x.from, x.to)}</li>)}
        </ol>
      </div>
    </>
  );
}
