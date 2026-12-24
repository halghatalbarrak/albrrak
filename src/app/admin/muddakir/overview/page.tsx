"use client";

import { useState } from "react";
import Link from "next/link";
import type { MuddakirOverview, OverviewHafiz } from "@/server/muddakir-overview";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "../../_home/home.module.css";
import j from "../../report/journey.module.css";
import { HafizReportView } from "./_HafizReport";
import r from "./hafiz.module.css";

const PILL: Record<OverviewHafiz["today"], string> = { done: s.pOk, open: s.pWarn, excused: "" };

/** رئيسيّة وضع «المُدَّكِر»: ورد اليوم، والمتأخّرون، والحفّاظ، والمشرفون. */
export default function MuddakirOverviewPage() {
  const { me } = useMe();
  const t = useT("muddakirOverview");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const f = (key: Parameters<typeof t>[0], v: Record<string, string>) => fill(t(key), v);
  const { data, state, retry } = useLoad<MuddakirOverview>("/api/muddakir/overview");
  const [search, setSearch] = useState("");

  const tr = useT("hafizReport");
  const { id: openId, open, close } = useOpenInUrl("hafiz");
  const opened = data?.hafiz.find((h) => h.studentId === openId) ?? null;
  useListPlace(!!opened);
  /** الاسم أينما ظهر يفتح تقرير صاحبه. */
  const name = (h: OverviewHafiz, className = r.name) => <button key={h.studentId} type="button" className={className} aria-label={fill(tr("open"), { name: h.name })} onClick={() => open(h.studentId)}>{h.name}</button>;

  const stageOf = (h: OverviewHafiz) => (h.phase === "MEMORIZE" ? f("stage", { n: n(h.stage) }) : t(`ph${h.phase}`));
  const inState = (st: OverviewHafiz["today"]) => (data?.hafiz ?? []).filter((h) => h.today === st);
  const late = (data?.hafiz ?? []).filter((h) => h.missed > 0).sort((a, b) => b.missed - a.missed);
  const q = normalizeArabic(search);
  const shown = (data?.hafiz ?? []).filter((h) => !q || normalizeArabic(h.name).includes(q));

  const group = (st: OverviewHafiz["today"], title: string) => {
    const rows = inState(st);
    if (st === "excused" && !rows.length) return null;
    return (
      <div data-testid={`ward-${st}`}>
        <h3 style={{ fontSize: 15, margin: "12px 0 6px" }}>{title} <span className={`${s.pill} ${PILL[st]}`}>{n(rows.length)}</span></h3>
        {rows.length ? <div className={c.badges}>{rows.map((h) => name(h, `${s.pill} ${PILL[st]} ${r.chip}`))}</div> : <p className={s.empty}>{t("nobody")}</p>}
      </div>
    );
  };

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/overview" title={t("title")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {opened && (
        <article>
          <header className={`${j.bar} no-print`}>
            <button type="button" className={c.btn} onClick={close}>{tr("back")}</button>
            <button type="button" className={`${c.btn} ${r.actions}`} onClick={() => window.print()}>{tr("print")}</button>
          </header>
          <h2 style={{ margin: "4px 0 8px", fontSize: 20, fontWeight: 700 }}>{opened.name}</h2>
          <HafizReportView key={opened.studentId} id={opened.studentId} />
        </article>
      )}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={s.grid} hidden={!!opened}>
          <section className={`${s.card} ${s.full}`} data-testid="ward-today">
            <div className={s.head}><h2>{t("todayTitle")}</h2><span className={s.muted}>{bothCalendars(data.today, locale)}</span></div>
            <b style={{ fontSize: 24 }}>{f("doneOf", { n: n(inState("done").length), total: n(data.hafiz.length) })}</b>
            <div className={s.stack} aria-hidden="true">
              {([["done", s.cDone], ["excused", s.cExcused], ["open", s.cOpen]] as const).map(([k, cls]) => inState(k).length > 0 && <i key={k} className={cls} style={{ flex: inState(k).length }} />)}
            </div>
            {group("done", t("gDone"))}
            {group("open", t("gOpen"))}
            {group("excused", t("gExcused"))}
            <p className={s.muted} style={{ margin: "12px 0 0" }}>{t("dayEnds")}</p>
            {data.pendingRequests > 0 && <Link className={c.btn} style={{ marginTop: 12, minHeight: 44 }} href="/admin/muddakir/requests">{f("requests", { n: n(data.pendingRequests) })}</Link>}
          </section>

          <section className={`${s.card} ${s.s6}`} data-testid="late">
            <div className={s.head}><h2>{t("lateTitle")}</h2></div>
            {late.length === 0 ? <p className={s.empty}>{t("lateNone")}</p> : (
              <>
                <p className={s.muted} style={{ margin: 0 }}>{t("lateNote")}</p>
                <div className={s.list}>
                  {late.map((h) => (
                    <div key={h.studentId} className={s.item}>
                      <div>
                        {name(h)}
                        <span className={s.muted}>{[h.supervisorName ?? t("noSupervisor"), h.unrecorded > 0 && f("lateUnrecorded", { n: n(h.unrecorded) })].filter(Boolean).join(" · ")}</span>
                      </div>
                      <span className={`${s.pill} ${h.missed > 1 ? s.pBad : s.pWarn}`}>{f("lateDays", { n: n(h.missed) })}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className={`${s.card} ${s.s6}`} data-testid="supervisors">
            <div className={s.head}><h2>{f("supTitle", { n: n(data.supervisors.length) })}</h2></div>
            {data.supervisors.length === 0 ? <p className={s.empty}>{t("supNone")}</p> : (
              <div className={s.list}>
                {data.supervisors.map((x) => (
                  <div key={x.id} className={s.item}>
                    <div><b>{x.name}</b></div>
                    <span className={`${s.pill} ${x.full ? s.pWarn : s.pOk}`}>{f("supLoad", { n: n(x.load), max: n(x.max) })}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={`${s.card} ${s.full}`} data-testid="all-hafiz">
            <div className={s.head}><h2>{f("hafizTitle", { n: n(data.hafiz.length) })}</h2></div>
            {data.hafiz.length === 0 ? <p className={s.empty}>{t("noHafiz")}</p> : (
              <>
                <div className={c.head}><input type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} style={{ height: 44 }} /></div>
                {shown.length === 0 && <p className={s.empty}>{t("noMatch")}</p>}
                <div className={s.list}>
                  {shown.map((h) => (
                    <div key={h.studentId} className={s.item} data-testid="hafiz-row">
                      <div>
                        {name(h)}
                        <span className={s.muted}>{stageOf(h)} · {h.supervisorName ?? <Link className={c.link} href="/admin/muddakir">{t("noSupervisor")} — {t("assign")}</Link>}</span>
                      </div>
                      <span className={`${s.pill} ${PILL[h.today]}`}>{t(`t_${h.today}`)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
