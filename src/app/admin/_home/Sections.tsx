"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { AdminHomeData, HomeFollowUp } from "@/server/admin-home";
import type { CompareMetric } from "@/server/circles-comparison";
import { clock, fill, hijriDayMonth, num, percent, weekday } from "@/lib/ui-format";
import { fmtDate } from "@/lib/format";
import { makkahDayDate } from "@/lib/makkah-day";
import { apiFetch } from "@/lib/api-fetch";
import { useT, useLocale } from "@/i18n/useT";
import { GuardianMessage } from "@/components/GuardianMessage";
import { KhatmDate } from "@/components/KhatmDate";
import s from "./home.module.css";

type P = { data: AdminHomeData };

/** اللغة ودوالّ العرض المشتركة بين الأقسام. */
function useHome() {
  const t = useT("adminHome");
  const locale = useLocale();
  return {
    t, locale,
    n: (x: number) => num(x, locale),
    pc: (x: number | null) => percent(x, locale),
    f: (key: string, vars: Record<string, string | number>) => fill(t(key), vars),
    day: (iso: string) => (locale === "ar" ? hijriDayMonth(iso.slice(0, 10), locale) : fmtDate(iso.slice(0, 10), locale)),
    stamp: (iso: string) => {
      const d = makkahDayDate(new Date(iso));
      return `${weekday(d, locale)} ${locale === "ar" ? hijriDayMonth(d, locale) : fmtDate(d, locale)} ${clock(iso, locale)}`;
    },
  };
}

function Card({ span, title, count, link, id, children }: { span: string; title: string; id?: string; count?: string; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section className={`${s.card} ${span}`} id={id}>
      <div className={s.head}>
        <h2>{title}{count && <span className={`${s.pill} ${s.pBad}`}>{count}</span>}</h2>
        {link && <Link className={s.more} href={link.href}>{link.label}</Link>}
      </div>
      {children}
    </section>
  );
}

const Bar = ({ pct, gold }: { pct: number | null; gold?: boolean }) => (
  <span className={`${s.bar} ${gold ? s.gold : ""}`}><i style={{ width: `${pct ?? 0}%` }} /></span>
);

const ratio = (a: number, b: number): number => (b > 0 ? Math.round((a / b) * 100) : 0);

/** ما يحتاج المدير اليوم، أوّل الصفحة: الحضور، والحلقات التي لم ترفع، وما ينتظر قراره. كلّ بطاقةٍ تفتح تفاصيلها. */
export function Today({ data }: P) {
  const { t, n, pc, f } = useHome();
  const k = data.kpis;
  const waiting = waitingKinds(data);
  const missing = data.circles.filter((c) => c.upload === "today").sort((a, b) => Number(b.overdue) - Number(a.overdue));
  const isHoliday = data.circles.length > 0 && data.circles.every((c) => c.upload === "off");
  const done = isHoliday ? t("kHoliday") : t("kAllUploaded");
  const card = (key: string, href: string, value: ReactNode, body: ReactNode, alert = false) => (
    <section className={`${s.card} ${s.todayCard} ${alert ? s.alert : ""}`} data-testid={key}>
      <Link href={href} className={s.todayMain}><span>{t(key)}</span><b>{value}</b><i aria-hidden="true">‹</i></Link>
      {body}
    </section>
  );
  return (
    <div className={s.today} data-testid="home-today">
      {card("kAttendance", "/admin/attendance", pc(k.attendancePct), (
        <>
          {k.attendancePct !== null && <Bar pct={k.attendancePct} />}
          <span className={s.muted}>{k.recorded ? f("kAttendanceSub", { present: n(k.present), total: n(k.students), avg: pc(k.avgAttendancePct) }) : f("kNoAttendance", { avg: pc(k.avgAttendancePct) })}</span>
        </>
      ))}
      {card("kNotUploaded", "#uploads", n(missing.length), missing.length ? (
        <div className={s.todayRows}>
          {missing.map((c) => (
            <Link key={c.id} href={`/admin/unified?circle=${c.id}`}>
              <span>{c.name} · {t(`slot${c.timeSlot}`)}</span>
              <span className={`${s.pill} ${c.overdue ? s.pBad : ""}`}>{t(c.overdue ? "cOverdue" : "cNotYet")}</span>
            </Link>
          ))}
        </div>
      ) : <span className={s.muted}>{done}</span>, missing.some((c) => c.overdue))}
      {card("kRequests", waiting.length === 1 ? REQUEST_HREF[waiting[0].kind] : "#requests", n(waiting.reduce((a, w) => a + w.count, 0)), waiting.length ? (
        <div className={s.todayRows}>
          {waiting.map(({ kind, count }) => <Link key={kind} href={REQUEST_HREF[kind]}><span>{f(`rc${kind}`, { n: n(count) })}</span><i aria-hidden="true">‹</i></Link>)}
        </div>
      ) : <span className={s.muted}>{t("rEmpty")}</span>)}
    </div>
  );
}

export function Kpis({ data }: P) {
  const { t, n, pc, f } = useHome();
  const k = data.kpis;
  const cards: { key: string; href: string; value: ReactNode; sub: string; bar?: number | null }[] = [
    { key: "kStudents", href: "/admin/students", value: n(k.students), sub: f("kStudentsSub", { new: n(k.newThisMonth), circles: n(k.circles) }) },
    { key: "kMastered", href: "/admin/unified", value: <>{n(k.mastered)} <small>/ {n(k.present)}</small></>, sub: f("kMasteredSub", { pct: pc(k.present ? ratio(k.mastered, k.present) : null) }), bar: ratio(k.mastered, k.present) },
    { key: "kFaces", href: "/admin/report", value: <>{n(k.hifzFaces)} <small>{t("kFacesUnit")}</small></>, sub: f("kFacesSub", { n: n(k.reviewFaces) }) },
    { key: "kMuddakir", href: "/admin/muddakir", value: <>{n(k.muddakir.done)} <small>/ {n(k.muddakir.total)}</small></>, sub: f("kMuddakirSub", { short: n(k.muddakir.shortfall), excused: n(k.muddakir.excused) }), bar: ratio(k.muddakir.done, k.muddakir.total) },
    { key: "kPoints", href: "/admin/economy", value: n(k.points), sub: f("kPointsSub", { n: n(k.pointsSpent) }) },
  ];
  return (
    <div className={s.kpis} data-testid="home-kpis">
      {cards.map((c) => (
        <Link key={c.key} href={c.href} className={s.kpi}>
          <span className={s.kLabel}>{t(c.key)}</span><b>{c.value}</b><span className={s.kSub}>{c.sub}</span>
          {c.bar !== undefined && <span className={s.bar} style={{ flex: "none", marginTop: 6 }}><i style={{ width: `${c.bar ?? 0}%` }} /></span>}
        </Link>
      ))}
    </div>
  );
}

export function CirclesToday({ data }: P) {
  const { t, locale, n, pc, f } = useHome();
  const sum = (k: "present" | "total" | "mastered" | "reviewFaces") => n(data.circles.reduce((a, c) => a + c[k], 0));
  return (
    <Card span={s.full} title={t("cTitle")} link={{ href: "/admin/circles", label: t("cAll") }}>
      {data.circles.length === 0 ? <p className={s.empty}>{t("upEmpty")}</p> : (
        <>
          <div className={s.scroll}>
            <table className={s.table}>
              <thead><tr>{["cCircle", "cAttendance", "cMastered", "cTarseekh", "cReview", "cPoints", "cUpload"].map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
              <tbody>
                {data.circles.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/admin/circles/${c.id}`}>{c.name}</Link>
                      <div className={s.muted}>{[c.teacherName, t(`slot${c.timeSlot}`), c.programKey && t(`prog${c.programKey}`)].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td><span className={s.meter}><bdi>{n(c.present)}/{n(c.total)}</bdi><Bar pct={ratio(c.present, c.total)} /></span></td>
                    <td>{n(c.mastered)}</td>
                    <td><span className={s.meter}>{pc(c.tarseekhPct)}{c.tarseekhPct !== null && <Bar pct={c.tarseekhPct} gold />}</span></td>
                    <td>{f("cReviewFaces", { n: n(c.reviewFaces) })}</td>
                    <td>{n(c.points)}</td>
                    <td>
                      {c.uploadedAt ? <span className={`${s.pill} ${c.upload === "late" ? s.pWarn : s.pOk}`}>{c.upload === "late" ? t("upLateMark") : "✓"} {clock(c.uploadedAt, locale)}</span>
                        : c.upload === "untimed" ? <span className={`${s.pill} ${s.pOk}`}>✓</span>
                          : c.upload === "today" ? <span className={`${s.pill} ${c.overdue ? s.pBad : ""}`}>{t(c.overdue ? "cOverdue" : "cNotYet")}</span>
                            : <span className={s.pill}>{t(c.upload === "off" ? "upOff" : "upNone")}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={s.muted} style={{ margin: "10px 0 0" }}>{f("cTotals", { p: sum("present"), t: sum("total"), m: sum("mastered"), r: sum("reviewFaces") })}</p>
        </>
      )}
    </Card>
  );
}

export function CirclesCompare({ data }: P) {
  const { t, locale, n, pc, f } = useHome();
  const [period, setPeriod] = useState<"week" | "month">("week");
  const rows = data.comparison[period];
  const partial = rows.filter((c) => c.uploadedDays < c.classDays);
  const sorted = (m: CompareMetric) => rows.flatMap((c) => (c.pct[m] === null ? [] : [{ id: c.circleId, name: c.name, pct: c.pct[m], change: c.change[m] }]))
    .sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name, "ar"));
  const names = partial.map((c) => f("xPartial", { name: c.name, n: n(c.uploadedDays), of: n(c.classDays) })).join(locale === "ar" ? "، " : ", ");
  return (
    <section className={s.full} data-testid="circles-compare">
      <div className={s.head}><h2>{t("xTitle")}</h2></div>
      <div className={s.quick} role="group" aria-label={t("xPeriod")}>
        {(["week", "month"] as const).map((p) => (
          <button key={p} type="button" aria-pressed={period === p} className={`${period === p ? s.btnPrimary : s.btn} ${s.round}`} onClick={() => setPeriod(p)}>{t(p === "week" ? "xWeek" : "xMonth")}</button>
        ))}
      </div>
      {rows.every((c) => c.uploadedDays === 0) ? <p className={s.empty}>{t(period === "week" ? "xEmptyWeek" : "xEmptyMonth")}</p> : (
        <div className={s.compare}>
          {(["attendance", "hifz", "tarseekh", "murajaah"] as const).map((m) => {
            const list = sorted(m);
            const last = list[list.length - 1];
            return (
              <div key={m} className={s.card} data-testid={`compare-${m}`}>
                <h3>{t(`x_${m}`)}</h3>
                {list.map((c) => {
                  // الأوّل أخضر، والأخير من ثلاثٍ فأكثر أحمر، ومن ساوى الأوّل فهو أوّل.
                  const tone = c.pct === list[0].pct ? "" : list.length > 2 && c.pct === last.pct ? s.red : s.tan;
                  return (
                    <div key={c.id} className={s.cmpRow}>
                      <Link href={`/admin/circles/${c.id}`}>{c.name}</Link>
                      <span className={`${s.bar} ${tone}`}><i style={{ width: `${c.pct}%` }} /></span>
                      <b>{pc(c.pct)}</b>
                      <Change value={c.change} />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      <p className={s.how}>▲ ▼ {t(period === "week" ? "xChangeWeek" : "xChangeMonth")}</p>
      <div className={s.how}>
        <b>{t("xHow")}</b>
        <ul>{["xHowAttendance", "xHowHifz", "xHowTarseekh", "xHowMurajaah", "xHowDays"].map((k) => <li key={k}>{t(k)}</li>)}</ul>
        {names && <p>{f("xPartialList", { list: names })}</p>}
      </div>
    </section>
  );
}

function Change({ value }: { value: number | null }) {
  const { t, n, f } = useHome();
  if (value === null) return <span className={s.muted} title={t("xNoPrevious")}>—</span>;
  if (value === 0) return <span className={s.muted} aria-label={t("xSame")}>=</span>;
  const up = value > 0;
  return <span className={up ? s.up1 : s.down1} aria-label={f(up ? "xUp" : "xDown", { n: n(Math.abs(value)) })}>{up ? "▲" : "▼"} {n(Math.abs(value))}</span>;
}

function FollowAction({ row }: { row: HomeFollowUp }) {
  const { t } = useHome();
  const cls = `${s.btn} ${s.small}`;
  const weakness = <Link className={cls} href={`/admin/students/${row.studentId}/weakness`}>{t("aWeakness")}</Link>;
  const message = row.days ? (
    <GuardianMessage reason={row.code === "ABSENT_CONSECUTIVE" ? "ABSENT" : "NO_HIFZ"} studentId={row.studentId} name={row.name} circleName={row.circleName ?? ""}
      days={row.days} female={row.gender === "FEMALE"} phone={row.guardianPhone} hasGuardian={row.hasGuardian} />
  ) : null;
  switch (row.code) {
    case "ABSENT_CONSECUTIVE":
      return message;
    case "NO_HIFZ_PROGRESS":
      return <span className={s.acts}>{message}{weakness}</span>;
    case "REPEATED_SECTION":
      return weakness;
    case "NO_GUARDIAN":
      return <Link className={cls} href={`/admin/students?student=${row.studentId}`}>{t("aLink")}</Link>;
    case "AWAITING_ACCEPTANCE":
      return <Link className={cls} href="/admin/enrollment">{t("aAdmit")}</Link>;
    default:
      return <Link className={cls} href={`/admin/students/${row.studentId}/placement`}>{t("aPlace")}</Link>;
  }
}

export function FollowUp({ data }: P) {
  const { t, n, f } = useHome();
  return (
    <Card span={s.s5} title={t("fTitle")} count={data.followUpTotal ? n(data.followUpTotal) : undefined} link={{ href: "/admin/students", label: t("fAll") }}>
      {data.followUp.length === 0 ? <p className={s.empty}>{t("fEmpty")}</p> : (
        <div className={s.list}>
          {data.followUp.map((r) => (
            <div className={s.item} key={r.studentId}>
              <span className={s.avatar} aria-hidden="true">{r.name.charAt(0)}</span>
              <div><b>{r.name}</b><span className={s.muted}>{[r.days && r.days > 2 && r.code !== "REPEATED_SECTION" ? f(`d${r.code}`, { n: n(r.days) }) : t(`f${r.code}`), r.circleName].filter(Boolean).join(" · ")}</span></div>
              <FollowAction row={r} />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function MuddakirToday({ data }: P) {
  const { t, n, pc, f } = useHome();
  const m = data.muddakir;
  const { done, total } = data.kpis.muddakir;
  const parts = [["mDone", m.done, s.cDone], ["mMadeUp", m.madeUp, s.cMade], ["mShort", m.shortfall, s.cShort], ["mExcused", m.excused, s.cExcused], ["mOpen", m.open, s.cOpen]] as const;
  return (
    <Card span={s.s4} title={t("mTitle")} link={{ href: "/admin/muddakir", label: t("mAll") }}>
      {total === 0 ? <p className={s.empty}>{t("mEmpty")}</p> : (
        <>
          <b style={{ fontSize: 28 }}>{pc(ratio(done, total))}</b>
          <div className={s.muted}>{f("mSummary", { done: n(done), total: n(total) })}</div>
          <div className={s.stack} aria-hidden="true">{parts.map(([k, v, c]) => v > 0 && <i key={k} className={c} style={{ flex: v }} />)}</div>
          <div className={s.legend}>{parts.map(([k, v, c]) => <span key={k}><i className={`${s.dot} ${c}`} />{t(k)} {n(v)}</span>)}</div>
          {m.behind.length > 0 && (
            <>
              <h3 style={{ fontSize: 15, margin: "12px 0 0" }}>{t("mBehind")}</h3>
              <div className={s.list}>
                {m.behind.map((b) => (
                  <div className={s.item} key={b.studentId}>
                    <div><b>{b.name}</b>{b.supervisorName && <span className={s.muted}>{f("mSupervisor", { name: b.supervisorName })}</span>}</div>
                    <span className={`${s.pill} ${b.days > 1 ? s.pBad : s.pWarn}`}>{f("mDays", { n: n(b.days) })}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}

export function NearestKhatmah({ data }: P) {
  const { t, n, pc, f } = useHome();
  const [first, ...rest] = data.khatmah;
  return (
    <Card span={s.s3} title={t("hTitle")}>
      {!first ? <p className={s.empty}>{t("hEmpty")}</p> : (
        <>
          <b style={{ fontSize: 28 }}>{pc(first.memorizedPct)}</b>
          <Bar pct={first.memorizedPct} gold />
          <b style={{ display: "block", marginTop: 8 }}>{first.name}</b>
          <div className={s.muted}>{first.circleName}</div>
          <div className={s.muted}>{f("hRemaining", { n: n(first.remainingFaces) })}</div>
          {first.khatm && <div style={{ marginTop: 8 }}><span className={s.muted}>{t("hExpected")}</span><br /><KhatmDate khatm={first.khatm} /></div>}
          {rest.length > 0 && (
            <div className={s.hbars} style={{ marginTop: 12 }}>
              {rest.map((r) => [<span key={`${r.studentId}n`}>{r.name}</span>, <Bar key={`${r.studentId}b`} pct={r.memorizedPct} gold />, <span key={`${r.studentId}p`}>{pc(r.memorizedPct)}</span>])}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export function Programs({ data }: P) {
  const { t, n, f } = useHome();
  const p = data.programs;
  const rows = [["progMARAQI", p.maraqi], ["progQAIDAH_MADANIYYAH", p.qaidah], ["pAwaiting", p.awaitingTest], ["pCompleted", p.completed]] as const;
  const total = rows.reduce((a, [, v]) => a + v, 0);
  return (
    <Card span={s.s6} title={t("pTitle")}>
      <div className={s.muted} style={{ marginBottom: 8 }}>{f("pStudents", { n: n(total) })}</div>
      <div className={s.hbars}>
        {rows.map(([k, v]) => [<span key={`${k}n`}>{t(k)}</span>, <Bar key={`${k}b`} pct={ratio(v, total)} />, <b key={`${k}v`}>{n(v)}</b>])}
      </div>
      <div className={s.tiles} style={{ marginTop: 14 }}>
        <div><div className={s.muted}>{t("pAge")}</div><b>{p.avgAge === null ? "—" : n(p.avgAge)}</b></div>
        <div><div className={s.muted}>{t("pGuardian")}</div><b><bdi>{n(p.withGuardian)} / {n(data.kpis.students)}</bdi></b></div>
        <div><div className={s.muted}>{t("pJuz")}</div><b>{n(p.juz)}</b></div>
      </div>
    </Card>
  );
}

export function Stars({ data }: P) {
  const { t, n, f } = useHome();
  return (
    <Card span={s.s6} title={t("sTitle")} link={{ href: "/admin/economy", label: t("sAll") }}>
      {data.stars.length === 0 ? <p className={s.empty}>{t("sEmpty")}</p> : (
        <div className={s.list}>
          {data.stars.map((x, i) => (
            <div className={s.item} key={x.studentId}>
              <span className={s.avatar}>{n(i + 1)}</span>
              <div><b>{x.name}</b><span className={s.muted}>{[x.circleName, x.sessions ? f("sLine", { m: n(x.mastered), t: n(x.sessions) }) : ""].filter(Boolean).join(" · ")}</span></div>
              <strong>{f("sPoints", { n: n(x.points) })}</strong>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function NextEvent({ data }: P) {
  const { t, n, f, stamp } = useHome();
  const e = data.event;
  return (
    <Card span={s.s4} title={e ? e.title : t("eTitle")} link={{ href: "/admin/events", label: t("eAll") }}>
      {!e ? <p className={s.empty}>{t("eEmpty")}</p> : (
        <>
          <b style={{ fontSize: 28 }}>{n(e.approved)}</b> <span className={s.muted}>{f("eApproved", { n: n(e.total) })}</span>
          <div className={s.hbars} style={{ margin: "8px 0" }}>
            {e.circles.map((c) => [<span key={`${c.name}n`}>{c.name}</span>, <Bar key={`${c.name}b`} pct={ratio(c.approved, c.total)} />, <bdi key={`${c.name}v`}>{n(c.approved)}/{n(c.total)}</bdi>])}
          </div>
          <div className={s.muted}>{f("eWhen", { time: stamp(e.departureAt), place: e.meetingPoint ?? e.place })}</div>
          {e.returnAt && <div className={s.muted}>{f("eReturn", { time: stamp(e.returnAt) })}</div>}
          <div className={s.muted}>{f("eDeadline", { time: stamp(e.consentDeadline) })}</div>
          {e.total > e.approved && <Link href="/admin/events" className={`${s.btn} ${s.small}`} style={{ marginTop: 8 }}>{f("eRemind", { n: n(e.total - e.approved) })}</Link>}
        </>
      )}
    </Card>
  );
}

type RequestKind = AdminHomeData["requests"][number]["kind"];
const REQUEST_HREF: Record<RequestKind, string> = {
  application: "/admin/applications", approval: "/admin/approvals", purchase: "/admin/market/orders", gift: "/admin/market", muddakir: "/admin/muddakir/requests",
};

/** الأنواع التي فيها ما ينتظر، بأعدادها. نوعٌ واحد ⟵ المؤشّر يفتح صفحته؛ أكثر ⟵ يفتح قائمتها هنا. */
function waitingKinds({ kpis: { requests: r } }: AdminHomeData): { kind: RequestKind; count: number }[] {
  const all: [RequestKind, number][] = [["application", r.applications], ["approval", r.approvals], ["purchase", r.deliveries], ["gift", r.gifts], ["muddakir", r.muddakir]];
  return all.filter(([, count]) => count > 0).map(([kind, count]) => ({ kind, count }));
}

export function Requests({ data }: P) {
  const { t, n, f, day } = useHome();
  return (
    <Card span={s.s4} title={t("rTitle")} id="requests">
      <div className={s.legend} style={{ marginBottom: 8 }}>
        {waitingKinds(data).map(({ kind, count }) => (
          <Link key={kind} className={s.more} href={REQUEST_HREF[kind]}>{f(`rc${kind}`, { n: n(count) })}</Link>
        ))}
      </div>
      {data.requests.length === 0 ? <p className={s.empty}>{t("rEmpty")}</p> : (
        <div className={s.list}>
          {data.requests.map((r) => (
            <div className={s.item} key={r.kind + r.id}>
              <div>
                <b>{r.kind === "approval" ? `${t(`ap${r.sub}`)}: ${r.label ?? "—"}` : f(`r${r.kind}`, { x: r.label ?? "—" })}</b>
                <span className={s.muted}>
                  {[r.kind === "purchase" ? r.sub : null, r.points !== null ? f("sPoints", { n: n(r.points) }) : null, f("rSince", { date: day(makkahDayDate(new Date(r.at))) })].filter(Boolean).join(" · ")}
                </span>
              </div>
              <Link className={`${s.btn} ${s.small}`} href={REQUEST_HREF[r.kind]}>{t(r.kind === "purchase" ? "rDeliver" : "rOpen")}</Link>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function Notes({ data }: P) {
  const { t, f } = useHome();
  const [gone, setGone] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const rows = data.notes.filter((x) => !gone.includes(x.id));

  async function act(id: string, body: { status: string; guardianBody?: string }) {
    setBusy(id); setFailed(false);
    const res = await apiFetch(`/api/notes/${id}`, { method: "PATCH", body });
    setBusy(null);
    if (res.ok) setGone((g) => [...g, id]); else setFailed(true);
  }

  return (
    <Card span={s.s4} title={t("nTitle")}>
      {failed && <p role="alert" style={{ color: "var(--color-danger)", margin: 0 }}>{t("nFailed")}</p>}
      {rows.length === 0 ? <p className={s.empty}>{t("nEmpty")}</p> : (
        <div className={s.list}>
          {rows.map((x) => (
            <div className={s.item} key={x.id} style={{ flexWrap: "wrap" }}>
              <div style={{ flexBasis: "100%" }}><b>{f("nAbout", { name: x.studentName })}</b><span className={s.muted}>«{x.body}» — {x.authorName}</span></div>
              <button type="button" disabled={busy === x.id} className={`${s.btn} ${s.small} ${s.ok}`} onClick={() => void act(x.id, { status: "INTERNAL" })}>{t("nRead")}</button>
              <button type="button" disabled={busy === x.id} className={`${s.btn} ${s.small}`} onClick={() => void act(x.id, { status: "SENT_TO_GUARDIAN", guardianBody: x.body })}>{t("nSend")}</button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const WEEK_HREF = { stageExam: "/admin/hasad?mode=STAGE", event: "/admin/events", lateDelivery: "/admin/market/orders" } as const;

export function Week({ data }: P) {
  const { t, locale, n } = useHome();
  return (
    <Card span={s.s8} title={t("wTitle")}>
      {data.week.length === 0 ? <p className={s.empty}>{t("wEmpty")}</p> : (
        <div className={s.tiles} style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          {data.week.map((w) => (
            <Link key={w.kind} href={WEEK_HREF[w.kind]} className={s.kpi}>
              <span className={s.kLabel}>{w.date ? weekday(w.date, locale) : t(`w${w.kind}`)}</span><b>{w.count !== null ? n(w.count) : w.title}</b>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}

export function Baydar({ data }: P) {
  const { t, n } = useHome();
  const m = data.market;
  const tiles = [["bDeliver", m.toDeliver], ["bGuardian", m.awaitingGuardian], ["bSpent", m.spentThisWeek], ["bSoldOut", m.soldOut]] as const;
  return (
    <Card span={s.s4} title={t("bTitle")} link={{ href: "/admin/market", label: t("bAll") }}>
      <div className={s.tiles} style={{ gridTemplateColumns: "1fr 1fr" }}>
        {tiles.map(([k, v]) => <div key={k}><div className={s.muted}>{t(k)}</div><b>{n(v)}</b></div>)}
      </div>
    </Card>
  );
}
