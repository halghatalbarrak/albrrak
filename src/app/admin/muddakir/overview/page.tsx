"use client";

import { useState } from "react";
import Link from "next/link";
import type { FollowRow, MuddakirOverview, OverviewHafiz } from "@/server/muddakir-overview";
import { AppShell, Modal, Skeleton, DateInput } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { chartOrder } from "@/lib/date-order";
import { bothCalendars, fill, num, weekday } from "@/lib/ui-format";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import h from "../../_home/home.module.css";
import j from "../../report/journey.module.css";
import { HafizReportView } from "./_HafizReport";
import { MessageHafiz } from "./_MessageHafiz";
import { SpreadSheet } from "./_SpreadSheet";
import r from "./hafiz.module.css";
import s from "./overview.module.css";

const GROUPS = [["done", "gDone", s.done, h.pOk], ["open", "gOpen", s.openDot, h.pWarn], ["excused", "gExcused", s.excused, ""]] as const;
const FIRST = 5;
const RING = 2 * Math.PI * 54;

/** رئيسيّة وضع «مُدَّكِر»: ما يحتاج قراراً، فورد اليوم، فالأسبوع، فمن يحتاج متابعة، فاليوم القرآنيّ. */
export default function MuddakirOverviewPage() {
  const { me } = useMe();
  const t = useT("muddakirOverview"), tr = useT("hafizReport");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const f = (key: Parameters<typeof t>[0], v: Record<string, string>) => fill(t(key), v);
  const { data, state, retry } = useLoad<MuddakirOverview>("/api/muddakir/overview");
  const { id: openId, open, close } = useOpenInUrl("hafiz");
  useListPlace(!!openId);
  const [names, setNames] = useState(false);
  const [everyone, setEveryone] = useState(false);
  const [sheet, setSheet] = useState<"spread" | "date" | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  const saveDate = async () => {
    setBusy(true);
    const res = await apiFetch("/api/muddakir/admin", { method: "POST", body: { action: "setting", key: "nextQuranDay", value: date } }).catch(() => null);
    const error = res?.ok ? null : ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("loadFailed");
    setBusy(false); setSheet(null);
    setMsg({ text: error ?? t(res?.status === 202 ? "savedRequest" : "saved"), bad: !!error });
    retry();
  };
  /** الاسم أينما ظهر يفتح تقرير صاحبه. */
  const name = (x: { studentId: string; name: string }, className = r.name) => <button key={x.studentId} type="button" className={className} aria-label={fill(tr("open"), { name: x.name })} onClick={() => open(x.studentId)}>{x.name}</button>;
  const reasons = (x: FollowRow) => [
    x.unrecorded === 7 ? t("silent") : x.missed > 0 && [f("missed", { n: n(x.missed) }), x.unrecorded > 0 && f("unrecorded", { n: n(x.unrecorded) })].filter(Boolean).join(locale === "ar" ? "، " : ", "),
    x.excuses && f("excuses", { n: n(x.excuses.used), limit: n(x.excuses.limit) }),
  ].filter(Boolean) as string[];

  const body = (d: MuddakirOverview) => {
    const of = (st: OverviewHafiz["today"]) => d.hafiz.filter((x) => x.today === st);
    const done = of("done").length, total = d.hafiz.length;
    const week = chartOrder(d.week, (x) => x.date), top = Math.max(1, ...week.map((x) => x.done ?? 0));
    const diff = d.lastWeek === null ? null : week.reduce((a, x) => a + (x.done ?? 0), 0) - d.lastWeek;
    const follow = everyone ? d.follow : d.follow.slice(0, FIRST);
    return (
      <div className={s.page} hidden={!!openId}>
        {(d.unassigned.length > 0 || d.pendingRequests > 0) && (
          <section className={`${h.card} ${s.alert}`} data-testid="alerts">
            <div className={h.head}><h2>{t("alertTitle")}</h2></div>
            {d.unassigned.length > 0 && (
              <div className={s.line}>
                <span>{f("noSup", { n: n(d.unassigned.length) })}</span>
                {d.supervisors.length === 0
                  ? <Link className={`${c.btnPrimary} ${s.tap}`} href="/admin/muddakir/supervisors">{t("noSupAdd")}</Link>
                  : <button type="button" className={`${c.btnPrimary} ${s.tap}`} onClick={() => setSheet("spread")}>{t("noSupSpread")}</button>}
              </div>
            )}
            {d.pendingRequests > 0 && <div className={s.line}><span>{f("requests", { n: n(d.pendingRequests) })}</span><Link className={`${c.btn} ${s.tap}`} href="/admin/muddakir/requests">{t("open")}</Link></div>}
          </section>
        )}

        <section className={h.card} data-testid="ward-today">
          <div className={h.head}><h2>{t("todayTitle")}</h2><span className={h.muted}>{bothCalendars(d.today, locale)}</span></div>
          {total === 0 ? <p className={h.empty}>{t("noHafiz")}</p> : (
            <>
              <div className={s.ward}>
                <div className={s.ring} role="img" aria-label={f("ringLabel", { n: n(done), total: n(total) })}>
                  <svg viewBox="0 0 124 124" aria-hidden><circle cx="62" cy="62" r="54" />{done > 0 && <circle className={s.fill} cx="62" cy="62" r="54" strokeDasharray={`${(done / total) * RING} ${RING}`} />}</svg>
                  <span className={s.mid} aria-hidden><b>{n(done)}</b>{f("ofTotal", { total: n(total) })}</span>
                </div>
                <dl className={s.counts}>
                  {GROUPS.map(([st, label, dot]) => <div key={st} data-testid={`count-${st}`}><i className={`${s.dot} ${dot}`} aria-hidden /><dt>{t(label)}</dt><dd>{n(of(st).length)}</dd></div>)}
                </dl>
              </div>
              <button type="button" className={`${c.btn} ${s.tap} ${s.wide}`} aria-expanded={names} onClick={() => setNames(!names)}>{t(names ? "hideNames" : "showNames")}</button>
              {names && (
                <div className={s.names}>
                  {GROUPS.map(([st, label, , pill]) => (
                    <div key={st} data-testid={`ward-${st}`}>
                      <h3>{t(label)}</h3>
                      {of(st).length ? <div className={c.badges}>{of(st).map((x) => name(x, `${h.pill} ${pill} ${r.chip}`))}</div> : <p className={h.empty}>{t("nobody")}</p>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {total > 0 && (
          <section className={h.card} data-testid="week">
            <div className={h.head}><h2>{t("weekTitle")}</h2></div>
            {diff !== null && <p style={{ margin: 0, fontWeight: 600, fontSize: 15 }} data-testid="week-diff">{diff === 0 ? t("weekSame") : f(diff > 0 ? "weekMore" : "weekLess", { n: n(Math.abs(diff)) })} <span className={h.muted} style={{ fontWeight: 400 }}>{t("weekSpan")}</span></p>}
            <ul className={s.bars}>
              {week.map((x) => (
                <li key={x.date} className={x.date === d.today ? s.today : x.done === null ? s.later : undefined} aria-label={x.done === null ? undefined : f("weekLabel", { day: weekday(x.date, locale), n: n(x.done) })}>
                  {x.done !== null && <b aria-hidden>{n(x.done)}</b>}
                  <i aria-hidden style={{ height: `${((x.done ?? 0) / top) * 96}px` }} />
                  <span aria-hidden>{weekday(x.date, locale, locale === "ar" ? "long" : "short")}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={h.card} data-testid="follow">
          <div className={h.head}><h2>{t("followTitle")}{d.follow.length > 0 && <span className={`${h.pill} ${h.pWarn}`}>{n(d.follow.length)}</span>}</h2></div>
          {d.follow.length === 0 ? <p className={h.empty}>{t("followNone")}</p> : follow.map((x) => (
            <div key={x.studentId} className={h.item} data-testid="follow-row">
              <div>
                {name(x)}
                {reasons(x).map((why) => <span key={why} className={s.why}>{why}</span>)}
                <span className={h.muted}>{x.supervisorName ?? t("noSupervisor")}</span>
              </div>
              <MessageHafiz name={x.name} phone={x.phone} />
            </div>
          ))}
          {d.follow.length > FIRST && <button type="button" className={`${c.btn} ${s.tap} ${s.wide}`} onClick={() => setEveryone(!everyone)}>{everyone ? t("showLess") : f("showAll", { n: n(d.follow.length) })}</button>}
        </section>

        <section className={h.card} data-testid="quran-day">
          <div className={h.head}><h2>{t("qdTitle")}</h2></div>
          <p className={c.sub}>{t("qdWhen")}</p>
          <div className={s.line}>
            <span>{d.quranDay.open ? t("qdOpen") : d.quranDay.next ? bothCalendars(d.quranDay.next, locale) : t("qdNone")}</span>
            {d.quranDay.open
              ? <Link className={`${c.btnPrimary} ${s.tap}`} href="/admin/muddakir/quran-day">{t("qdGo")}</Link>
              : <button type="button" className={`${d.quranDay.next ? c.btn : c.btnPrimary} ${s.tap}`} onClick={() => { setDate(d.quranDay.next ?? ""); setSheet("date"); }}>{t(d.quranDay.next ? "qdChange" : "qdSet")}</button>}
          </div>
        </section>
      </div>
    );
  };

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/overview" title={t("title")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {msg && !openId && <p role={msg.bad ? "alert" : "status"} className={msg.bad ? c.error : c.note} style={{ marginBottom: 12 }}>{msg.text}</p>}
      {openId && (
        <article>
          <header className={`${j.bar} no-print`}>
            <button type="button" className={c.btn} onClick={close}>{tr("back")}</button>
            <button type="button" className={`${c.btn} ${r.actions}`} onClick={() => window.print()}>{tr("print")}</button>
          </header>
          <HafizReportView key={openId} id={openId} />
        </article>
      )}
      {data ? body(data) : state !== "failed" && <Skeleton height={320} />}
      {data && sheet === "spread" && <SpreadSheet data={data} onClose={() => setSheet(null)} onDone={(text, bad) => { setSheet(null); setMsg({ text, bad }); retry(); }} />}
      {data && sheet === "date" && (
        <Modal open sheet onClose={() => setSheet(null)} title={t("qdTitle")} footer={<button type="button" className={`${c.btnPrimary} ${s.tap}`} disabled={busy || !date || date < data.today} onClick={() => void saveDate()}>{t("save")}</button>}>
          <label className={c.field}>{t("qdDate")}<DateInput min={data.today} value={date} onChange={(e) => setDate(e.target.value)} style={{ minHeight: 44 }} /></label>
          {date >= data.today && <p className={c.sub}>{bothCalendars(date, locale)}</p>}
        </Modal>
      )}
    </AppShell>
  );
}
