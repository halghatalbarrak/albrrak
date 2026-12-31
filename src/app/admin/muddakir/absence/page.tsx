"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AbsencePage } from "@/server/quran-day-absence";
import type { ChatState, ChatStatus } from "@/server/suspension-chat";
import type { RecordSummary } from "@/server/quran-day-record";
import { AppShell, Modal, Skeleton, DateInput } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { ChatDecision, ChatHead, SuspensionChat } from "@/components/SuspensionChat";
import { HasadHistoryBadges } from "@/components/HasadHistory";
import { QuranDayRecord } from "@/components/QuranDayRecord";
import { MeetingAbsences } from "./_Meeting";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { ago, bothCalendars, fill, hijriDayMonth, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "./absence.module.css";

const API = "/api/muddakir/quran-day/absence", CHAT = "/api/muddakir/quran-day/chat";
const APOLOGY = { PENDING: ["stPENDING", c.warn], ACCEPTED: ["stACCEPTED", c.ok], REJECTED: ["stREJECTED", c.no] } as const;
const DECISION = { RESTORED: ["dRESTORED", c.ok], EXPELLED: ["dEXPELLED", c.no], ATTENDED: ["dATTENDED", ""] } as const;

type Filter = "ALL" | "WAITING" | "SENT" | "NEW";
const FILTERS = [["ALL", "fAll"], ["WAITING", "fWAITING"], ["SENT", "fSENT"], ["NEW", "fNEW"]] as const;
const FILTER_OF: Record<ChatState, Filter> = { WAITING: "WAITING", NEW: "NEW", UNREAD: "SENT", READ: "SENT" };
const MARK: Record<ChatState, string> = { WAITING: "●", NEW: "", UNREAD: "✓", READ: "✓✓" };
const TITLE = { restore: "restoreTitle", attended: "fixTitle" } as const;

/** المعتذرون عن اليوم القرآنيّ والموقوفون: إدارة المنصّة تقرأ وتبتّ، ومدير البرنامج يطّلع ويحدّد اليوم التعويضيّ. */
export default function QuranDayAbsencePage() {
  const { me } = useMe();
  const t = useT("listeners"), tp = useT("pledge");
  const locale = useLocale();
  const { data, state, retry } = useLoad<AbsencePage>(API);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState<{ action: "restore" | "attended" | "schedule" | "record" | "exclude"; id: string; studentId: string; name: string } | null>(null);
  const [value, setValue] = useState("");
  const [listener, setListener] = useState("");
  const [chat, setChat] = useState<{ id: string; studentId: string; name: string; decision: string | null; at: string; summary?: RecordSummary } | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [more, setMore] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const n = (x: number) => num(x, locale);
  const today = makkahDayDate(new Date());
  const date = (iso: string) => bothCalendars(iso.length > 10 ? makkahDayDate(new Date(iso)) : iso, locale);

  const send = async (body: { action: string; id?: string; [x: string]: unknown }) => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(API, { method: "POST", body }).catch(() => null);
    setBusy(false);
    setFailed(!res?.ok);
    if (res?.ok) {
      setAsked(null); setTurn((x) => x + 1);
    }
    retry();
  };
  const ask = (action: "restore" | "attended" | "schedule" | "record" | "exclude", x: { id: string; studentId: string; name: string }, day = "", by = "") => {
    setValue(day); setListener(by); setFailed(false); setAsked({ action, id: x.id, studentId: x.studentId, name: x.name });
  };
  // الحال تتحدّث وحدها كلّ 30 ثانية، والقائمة باقيةٌ في مكانها، فلا يضيع موضع التمرير.
  useEffect(() => {
    if (chat || asked) return;
    const again = () => { if (document.visibilityState === "visible") retry(); };
    const timer = setInterval(again, 30_000);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [chat, asked, retry]);
  const openChat = (x: { id: string; studentId: string; name: string; at: string; summary?: RecordSummary }, decision: string | null) => { setFailed(false); setChat({ id: x.id, studentId: x.studentId, name: x.name, decision, at: x.at, summary: x.summary }); };
  const keep = async () => {
    setBusy(true); setFailed(false);
    const res = await apiFetch(CHAT, { method: "POST", body: { id: chat!.id, action: "keep" } }).catch(() => null);
    setBusy(false); setFailed(!res?.ok); setTurn((x) => x + 1);
  };
  const closeChat = () => {
    const id = chat!.id;
    setChat(null); retry();
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-chat="${id}"]`)?.focus({ preventScroll: true }));
  };
  /** آخر ما كُتب وكاتبه. ومن لم يُراسَل فاعتذاره قبل اليوم إن وُجد. */
  const said = ({ last }: ChatStatus, apology: string | null) => {
    if (!last) return apology ? <><b>{t("hisApology")}</b> {apology}</> : t("excuseMissing");
    const who = last.from === "HAFIZ" ? t("byHim") : last.mine ? t("byYou") : last.by ? fill(t("byOther"), { name: last.by }) : null;
    return <>{who && <b>{who}</b>} {last.kind === "KEPT" ? t("keptShort") : last.body}</>;
  };
  const undated = data?.owed.filter((x) => !x.makeupDate).length ?? 0;
  const summary = (x: RecordSummary) => <p className={c.sub}>{fill(t("summary"), { attended: n(x.attended), apologised: n(x.apologised), absent: n(x.absent), suspended: n(x.suspended) })}</p>;
  const recordButton = (x: { id: string; studentId: string; name: string }) => <button type="button" className={c.btn} onClick={() => ask("record", x)}>{t("record")}</button>;
  const error = failed && <p role="alert" className={c.error}>{t("failed")}</p>;

  const owed = data && (
    <>
      {data.owed.length > 0 && <h2>{fill(t("owedTitle"), { n: n(data.owed.length) })}</h2>}
      {data.owed.map((x) => (
        <section key={x.id} className={c.card} data-testid="owed">
          <h3>{x.name}</h3>
          <div className={c.badges}>
            <span className={`${c.badge} ${x.makeupDate ? "" : c.warn} ${s.wrap}`}>{x.makeupDate ? date(x.makeupDate) : t("makeupNoDate")}</span>
            {x.makeupDate && x.makeupDate < today && <span className={`${c.badge} ${c.no}`}>{t("makeupPassed")}</span>}
          </div>
          {x.makeupDate && x.listener && <p className={c.sub}>{fill(t("withListener"), { name: x.listener })}</p>}
          <HasadHistoryBadges history={x.history} />
          {x.history && !x.history.pledge && <p className={c.sub}>{tp("unsigned")}</p>}
          {!data.schedules && !x.makeupDate && <p className={c.sub}>{tp("managerSets")}</p>}
          <div className={c.acts}>
            {data.schedules && <button type="button" className={x.makeupDate ? c.btn : c.btnPrimary} disabled={busy} onClick={() => ask("schedule", x, x.makeupDate ?? "", x.listenerId ?? "")}>{t(x.makeupDate ? "changeMakeup" : "setMakeup")}</button>}
            {recordButton(x)}
          </div>
        </section>
      ))}
    </>
  );
  const shown = data?.suspended.filter((x) => filter === "ALL" || (x.chat && FILTER_OF[x.chat.state] === filter)) ?? [];
  const suspended = data && (
    <>
      <h2 className={data.admin && data.suspended.length ? s.hidden : undefined}>{fill(t("suspendedTitle"), { n: n(data.suspended.length) })}</h2>
      {data.suspended.length === 0 && <p className={c.sub}>{t("suspendedNone")}</p>}
      {data.admin && data.suspended.length > 0 && (
        <div className={s.filters} data-testid="chat-filters">
          {FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{t(label)} <b>{n(key === "ALL" ? data.suspended.length : data.suspended.filter((x) => x.chat && FILTER_OF[x.chat.state] === key).length)}</b></button>)}
        </div>
      )}
      {data.suspended.length > 0 && shown.length === 0 && <p className={c.sub}>{t("fNone")}</p>}
      {shown.map((x) => x.chat ? (
        <section key={x.id} className={`${s.chat} ${s[x.chat.state]}`} data-testid="suspended" data-state={x.chat.state}>
          <div className={s.top}><h3>{x.name}</h3><time dateTime={x.chat.last?.at}>{x.chat.last ? ago(x.chat.last.at, new Date(), locale) ?? t("timeNow") : "—"}</time></div>
          <p className={s.state}>{MARK[x.chat.state] && <i aria-hidden="true">{MARK[x.chat.state]}</i>}{t(`st${x.chat.state}`)}</p>
          <p className={s.last}>{said(x.chat, x.apology)}</p>
          <HasadHistoryBadges history={x.history} />
          <div className={s.acts}>
            <button type="button" className={s.talk} data-chat={x.id} onClick={() => openChat(x, null)}>{t("chat")}{x.fresh > 0 && <span className={s.fresh} role="img" aria-label={fill(t("newCount"), { n: n(x.fresh) })}>{n(x.fresh)}</span>}</button>
            <button type="button" disabled={busy} onClick={() => ask("restore", x)}>{t("restore")}</button>
            <button type="button" aria-expanded={more === x.id} onClick={() => setMore(more === x.id ? null : x.id)}>{t("more")}</button>
            {more === x.id && (
              <div className={s.more}>
                <button type="button" disabled={busy} onClick={() => ask("attended", x)}>{t("fixMark")}</button>
                {x.history?.due && <button type="button" disabled={busy} onClick={() => ask("exclude", x)}>{tp("exclude")}</button>}
                <Link href={`/admin/muddakir/expel?hafiz=${x.studentId}`}>{t("expel")}</Link>
                <button type="button" onClick={() => ask("record", x)}>{t("record")}</button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section key={x.id} className={c.card} data-testid="suspended">
          <h3>{x.name}</h3>
          <p className={c.sub}>{fill(t("suspendedAt"), { date: date(x.at) })}</p>
          <div className={c.badges}>
            <span className={`${c.badge} ${x.hasExcuse ? c.ok : ""}`}>{t(x.hasExcuse ? "excuseWritten" : "excuseMissing")}</span>
          </div>
          {summary(x.summary)}
          <HasadHistoryBadges history={x.history} />
          <div className={c.acts}>
            {recordButton(x)}
          </div>
        </section>
      ))}
    </>
  );

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/absence" noHero title={t("absTitle")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {!asked && !chat && error}
      {chat && (
        <SuspensionChat id={chat.id} turn={turn} onLoad={(x) => { if (x && x.decision !== chat.decision) setChat({ ...chat, decision: x.decision }); }}
          head={<ChatHead title={chat.name} onBack={closeChat}
            sub={[t("chatHafiz"), t("crumb"), ...(chat.summary ? [fill(t("chatSummary"), { attended: n(chat.summary.attended), apologised: n(chat.summary.apologised), absent: n(chat.summary.absent) })] : [])].join(" · ")}
            state={chat.decision ? t(DECISION[chat.decision as keyof typeof DECISION][0]) : fill(t("chatState"), { date: hijriDayMonth(makkahDayDate(new Date(chat.at)), locale) })} />}
          foot={<ChatDecision busy={busy} error={!asked && error} onRestore={() => ask("restore", chat)} onKeep={() => void keep()} expelHref={`/admin/muddakir/expel?hafiz=${chat.studentId}`} />} />
      )}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={`${c.form} ${s.page}`} inert={!!chat}>
          {data.schedules && undated > 0 && <p role="status" className={`${c.note} ${s.alert}`}>{fill(t("owedAlert"), { n: n(undated) })}</p>}
          {!data.admin && <p className={c.note}>{t("absReadOnly")}</p>}

          {data.admin ? <>{suspended}{owed}</> : <>{owed}{suspended}</>}
          {data.meeting && <MeetingAbsences meeting={data.meeting} admin={data.admin} busy={busy} send={send} onExclude={(x) => ask("exclude", x)} />}

          <h2>{fill(t("apologiesTitle"), { n: n(data.apologies.length) })}</h2>
          {data.apologies.length === 0 && <p className={c.sub}>{t("apologiesNone")}</p>}
          {data.apologies.map((a) => {
            const [label, tone] = APOLOGY[a.status as keyof typeof APOLOGY];
            return (
              <section key={a.id} className={c.card} data-testid="apology">
                <h3>{a.name}</h3>
                <p className={c.sub}>{date(a.at)}</p>
                <div className={c.badges}>
                  <span className={`${c.badge} ${tone}`}>{t(label)}</span>
                </div>
                {a.reason && <p className={`${c.note} ${s.text}`}>{a.reason}</p>}
                {summary(a.summary)}
                <div className={c.acts}>
                  {data.admin && a.status === "PENDING" && <>
                    <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void send({ action: "accept", id: a.id })}>{t("accept")}</button>
                    <button type="button" className={c.btn} disabled={busy} onClick={() => void send({ action: "reject", id: a.id })}>{t("reject")}</button>
                  </>}
                  {recordButton(a)}
                </div>
              </section>
            );
          })}

          {data.decided.length > 0 && (
            <>
              <h2>{t("decidedTitle")}</h2>
              <ul className={`${c.card} ${s.list}`}>
                {data.decided.map((x) => {
                  const [label, tone] = DECISION[x.decision as keyof typeof DECISION];
                  return <li key={x.id}><b>{x.name}</b><span className={`${c.badge} ${tone} ${s.wrap}`}>{t(label)}</span><span className={c.sub}>{[date(x.at), x.by && fill(t("decidedBy"), { name: x.by }), x.reason].filter(Boolean).join(" · ")}</span><button type="button" className={c.link} onClick={() => ask("record", x)}>{t("record")}</button>{x.chat && <button type="button" className={c.link} onClick={() => openChat(x, x.decision)}>{t("chatRead")}</button>}{data.admin && x.decision === "RESTORED" && <button type="button" className={c.link} onClick={() => ask("attended", x)}>{t("fixMark")}</button>}</li>;
                })}
              </ul>
            </>
          )}
        </div>
      )}
      {asked?.action === "record" && <Modal open onClose={() => setAsked(null)} title={fill(t("recordTitle"), { name: asked.name })}><QuranDayRecord studentId={asked.studentId} /></Modal>}
      {asked && asked.action !== "record" && (
        <Modal open onClose={() => setAsked(null)} title={asked.action === "schedule" ? `${t("dayStateMakeup")}: ${asked.name}` : asked.action === "exclude" ? fill(tp("excludeTitle"), { name: asked.name }) : fill(t(TITLE[asked.action]), { name: asked.name })}>
          <form className={`${c.form} ${s.page}`} onSubmit={(e) => { e.preventDefault(); void send(asked.action === "exclude" ? { action: "exclude", id: asked.studentId } : { action: asked.action, id: asked.id, ...(asked.action === "schedule" ? { date: value, listenerId: listener } : { reason: value }) }); }}>
            {asked.action === "schedule" ? (
              <>
                <label className={c.field}>{t("makeupDate")}<DateInput required min={today} value={value} onChange={(e) => setValue(e.target.value)} /></label>
                {value && <p className={c.sub}>{date(value)}</p>}
                <label className={c.field}>{t("makeupListener")}
                  <select required value={listener} onChange={(e) => setListener(e.target.value)}>
                    <option value="">{t("pickListener")}</option>
                    {data?.listeners.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </label>
              </>
            ) : asked.action === "exclude" ? <p>{tp("excludeNote")}</p> : asked.action === "attended" ? <p>{t("fixNote")}</p> : (
              <>
                <QuranDayRecord studentId={asked.studentId} />
                <p>{t("restoreNote")}</p>
                <label className={c.field}>{t("reasonOptional")}<textarea maxLength={500} rows={3} value={value} onChange={(e) => setValue(e.target.value)} /></label>
              </>
            )}
            {error}
            <div className={c.acts}>
              <button type="submit" className={c.btnPrimary} disabled={busy || (asked.action === "schedule" && (!value.trim() || !listener))}>{asked.action === "exclude" ? tp("excludeYes") : asked.action === "schedule" ? t("makeupSave") : t(asked.action === "attended" ? "fixYes" : asked.action)}</button>
              <button type="button" className={c.btn} disabled={busy} onClick={() => setAsked(null)}>{t("cancel")}</button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
  );
}
