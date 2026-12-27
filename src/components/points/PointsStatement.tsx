"use client";

import { levelNote, type MasteryLevel } from "@/i18n/mastery";
import { masteryLimits } from "@/lib/points";
import { useState } from "react";
import type { PointsStatement as Data, StatementRow } from "@/server/points-statement";
import { Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import s from "./points.module.css";

const LTR = ({ children }: { children: string }) => <bdi dir="ltr">{children}</bdi>;

/** «كشف نقاطي»: الرصيد، والمداومة، و«كيف أكسب؟»، ثمّ كلّ يومٍ بحركاته وأسبابها. `child`: ابن وليّ الأمر. */
export function PointsStatement({ child }: { child?: string }) {
  const t = useT("points");
  const locale = useLocale();
  const url = `/api/me/points${child ? `?child=${encodeURIComponent(child)}` : ""}`;
  const { data, state, retry } = useLoad<Data>(url);
  const [older, setOlder] = useState<Data[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const n = (x: number) => num(x, locale);

  if (!data) return state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <Skeleton height={420} />;
  const before = (older.at(-1) ?? data).before;
  const more = async () => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(`${url}${child ? "&" : "?"}before=${before}`).catch(() => null);
    const next = res?.ok ? ((await res.json().catch(() => null)) as Data | null) : null;
    if (next) setOlder((o) => [...o, next]); else setFailed(true);
    setBusy(false);
  };
  const days = [data, ...older].flatMap((p) => p.days);

  return (
    <div className={s.page} data-testid="points-statement">
      <div className={s.top}><span>{t(child ? "balanceChild" : "balance")}</span><b data-testid="points-balance">{n(data.balance)}</b></div>
      <div className={s.three}>
        {(["earned", "deducted", "spent"] as const).map((k) => <div key={k} data-testid={`points-${k}`}><b>{n(data[k])}</b><span>{t(k)}</span></div>)}
      </div>
      {data.streak && (
        <section className={s.box} data-testid="points-streak">
          <h2>{fill(t("streakTitle"), { n: n(data.streak.now), of: n(data.streak.goal) })}</h2>
          <div className={s.dots} aria-hidden="true">{Array.from({ length: data.streak.goal }, (_, i) => <i key={i} className={i < data.streak!.now ? s.on : undefined} />)}</div>
          <p>{fill(t("streakNote"), { of: n(data.streak.goal), v: n(data.earn.values.streakBonus) })}</p>
        </section>
      )}
      <HowToEarn earn={data.earn} />
      <section className={s.log}>
        <h2>{t("logTitle")}</h2>
        {days.length === 0 && <p className={c.empty}>{t("empty")}</p>}
        {days.map((d) => (
          <div key={d.day} className={s.day} data-testid="points-day">
            <h3>{bothCalendars(d.day, locale)}</h3>
            <ul>{d.rows.map((r) => <Row key={r.id} row={r} />)}</ul>
          </div>
        ))}
        {failed && <p role="alert" className={c.error}>{t("loadFailed")}</p>}
        {before && <button type="button" className={c.btn} style={{ minHeight: 48 }} disabled={busy} onClick={() => void more()}>{t("older")}</button>}
      </section>
    </div>
  );
}

function Row({ row: r }: { row: StatementRow }) {
  const t = useT("points");
  const td = useDataText();
  const locale = useLocale();
  const facts = Object.fromEntries(Object.entries(r.facts).map(([k, v]) => [k, typeof v === "number" ? num(v, locale) : td(v)]));
  const why = [r.code !== "NOTE" && fill(t(r.code), { ...facts, by: r.by ?? "" }).replace(r.text ? /\.$/ : /^$/, ""), r.text && td(r.text)].filter(Boolean).join(": ");
  const unsure = r.state === "PENDING" && r.amount === 0;
  const sum = `${r.amount > 0 ? "+" : r.amount < 0 ? "−" : ""}${num(Math.abs(r.amount), locale)}`;
  return (
    <li className={r.cancelled ? s.off : undefined} data-testid="points-row" data-code={r.code}>
      <b>{r.rule ? t(`r_${r.rule}`) : td(r.item ?? "") || t("UNKNOWN")}</b>
      <span className={`${s.sum} ${r.state === "PENDING" ? s.wait : r.amount > 0 ? s.plus : r.amount < 0 ? s.minus : ""}`}>{unsure ? "…" : <LTR>{sum}</LTR>}</span>
      <p>{why}</p>
      {r.facts.asked !== undefined && <p>{fill(t("asked"), facts)}</p>}
      {r.state === "PENDING" && <span className={s.tag}>{t(r.rule === "HASAD" ? "pendingAdmin" : "pending")}</span>}
      {r.cancelled && <span className={s.tag}>{t("cancelled")}</span>}
    </li>
  );
}

function HowToEarn({ earn }: { earn: Data["earn"] }) {
  const t = useT("points"), tr = useT("reports");
  const td = useDataText();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const v = earn.values, n = (x: number) => num(x, locale);
  type Line = { label: string; note?: string; value: number; /** يُذكر ولو كان صفراً. */ always?: boolean };
  const level = (k: MasteryLevel) => levelNote(k, masteryLimits(v), tr, locale);
  const groups: { title: string; lines: Line[] }[] = [];
  if (earn.groups.includes("daily")) groups.push({ title: "g_daily", lines: [
    { label: t("v_ward"), value: v.ward, note: v.returnPercent === 100 ? undefined : v.returnPercent === 50 ? t("halfRow") : fill(t("percentRow"), { n: n(v.returnPercent) }) },
    { label: t("v_review"), value: v.review }, { label: t("v_missed"), value: -v.missed },
    { label: t("v_streakBonus"), note: fill(t("streakRow"), { n: n(v.streakDays) }), value: v.streakBonus }, { label: t("v_recitation"), value: v.recitation },
  ] });
  if (earn.groups.includes("quran") || earn.listener) groups.push({ title: "g_quran", lines: [
    ...(earn.groups.includes("quran") ? [
      { label: t("v_quranExcellent"), note: level("excellent"), value: v.quranExcellent },
      { label: t("v_quranPass"), note: level("pass"), value: v.quranPass },
      { label: t("quranFailed"), note: level("fail"), value: 0, always: true },
      { label: t("v_quranAbsent"), value: -v.quranAbsent },
    ] : []),
    ...(earn.listener ? [{ label: t("v_listener"), value: v.listener }] : []),
  ] });
  if (earn.groups.includes("hasad")) groups.push({ title: "g_hasad", lines: (["hizbPass", "hizbExcellent", "stagePass", "stageExcellent"] as const).map((k) => ({ label: t(`v_${k}`), value: v[k] })) });
  if (earn.items.length) groups.push({ title: "g_circle", lines: earn.items.map((i) => ({ label: td(i.name), value: i.value })) });
  return (
    <section className={s.box} data-testid="points-how">
      <button type="button" className={s.how} aria-expanded={open} onClick={() => setOpen(!open)}>{t("howTitle")}<small>{open ? t("howLess") : "▾"}</small></button>
      {open && groups.map((g) => (
        <div key={g.title}>
          <h3 className={s.group}>{t(g.title)}</h3>
          <ul className={s.earn}>
            {g.lines.filter((l) => l.value !== 0 || l.always).map((l, i) => (
              <li key={i}><span>{l.label}{l.note && <small>{l.note}</small>}</span><span className={`${s.sum} ${l.value > 0 ? s.plus : l.value < 0 ? s.minus : ""}`}><LTR>{`${l.value > 0 ? "+" : l.value < 0 ? "−" : ""}${n(Math.abs(l.value))}`}</LTR></span></li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
