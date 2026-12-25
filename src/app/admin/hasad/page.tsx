"use client";

import { useCallback, useEffect, useState } from "react";
import { CASE_KINDS, MAX_ATTEMPTS, type CaseKind } from "@/lib/hasad-rating";
import type { AttemptOutcome, AttemptView } from "@/server/hasad-cases";
import type { HasadCaseRow, HasadOverview, HasadRecentRow } from "@/server/hasad-overview";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, hijriDayMonth, num } from "@/lib/ui-format";
import { useListPlace } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import { Draw } from "./_Draw";
import { Backlog, EmergencyDialog, Seasons, send } from "./_Manage";
import { Session, type SessionOutcome, type SessionProps } from "./_Session";
import { SettingsDialog } from "./_Settings";
import s from "./hasad.module.css";

const TABS = ["DUE", "APPROVAL", "RESULTS", "SEASONS", "BACKLOG", "DRAW"] as const;
type Tab = (typeof TABS)[number];
const MANAGER_TABS: readonly Tab[] = ["APPROVAL", "SEASONS", "BACKLOG"];
type Filter = CaseKind | "ALL";
type Ask = { kind: "cancel" | "reject"; row: HasadCaseRow };

/** الحصاد (الحكم ١٠): المستحقّون، وجلسة المختبِر، وما تفتحه الإدارة وتعتمده. */
export default function HasadPage() {
  const td = useDataText();
  const { me } = useMe();
  const t = useT("hasad");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [data, setData] = useState<HasadOverview | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [tab, setTab] = useState<Tab>("DUE");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [verdict, setVerdict] = useState<"ALL" | "PASSED" | "FAILED">("ALL");
  const [session, setSession] = useState<SessionProps | null>(null);
  useListPlace(!!session);
  const [dialog, setDialog] = useState<"settings" | "emergency" | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/hasad/overview").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    setFailed(null);
    setData((await res.json()) as HasadOverview);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const want = TABS.find((x) => x === new URLSearchParams(window.location.search).get("tab"));
    if (want) setTab(want);
  }, []);

  const close = () => { setSession(null); void load(); };
  const say = (message: string) => { setNotice(message); setError(null); void load(); };
  const act = async (url: string, method: string, body: object | undefined, message: string): Promise<boolean> => {
    setBusy(true); setError(null); setNotice(null);
    const r = await send(url, method, body, t("failed"));
    setBusy(false);
    if ("error" in r) { setError(r.error); return false; }
    say(message);
    return true;
  };

  const startCase = async (r: HasadCaseRow) => {
    setBusy(true); setError(null); setNotice(null);
    const url = `/api/hasad/cases/${r.id}`;
    const res = await send<AttemptView>(url, "POST", { action: "open" }, t("failed"));
    setBusy(false);
    if ("error" in res) { setError(res.error); return; }
    const v = res.data;
    setSession({
      kind: v.kind, studentId: v.studentId, name: v.name, scope: [v.circle, v.label && td(v.label)].filter(Boolean).join(" · "), attemptNo: v.attemptNo,
      steps: v.steps, position: v.position, reached: v.reached, findings: v.findings, sessionEnds: v.sessionEnds, sessionNo: v.sessionNo, onClose: close,
      onSave: async (position, findings) => !!(await apiFetch(url, { method: "POST", body: { action: "save", attemptId: v.attemptId, position, findings } }).catch(() => null))?.ok,
      onFinish: async (position, findings) => {
        const done = await send<AttemptOutcome>(url, "POST", { action: "finish", attemptId: v.attemptId, position, findings }, t("failed"));
        return "error" in done ? done.error : done.data;
      },
    });
  };

  const startDraw = async (lotId: string, studentId: string, name: string, circle: string) => {
    setBusy(true); setError(null);
    const url = `/api/hasad/draw/${lotId}`;
    const res = await send<{ pages: number[] }>(url, "GET", undefined, t("failed"));
    setBusy(false);
    if ("error" in res) { setError(res.error); return; }
    if (res.data.pages.length === 0) { setError(t("noFaces")); return; }
    const steps = res.data.pages.map((page) => ({ page, group: 0, parts: [] }));
    setSession({
      kind: "DRAW", studentId, name, scope: circle, steps, position: 0, reached: 0, findings: { errors: [], hesitations: [] }, sessionEnds: [], sessionNo: 1, onClose: close,
      onFinish: async (_, f) => {
        const done = await send<Pick<SessionOutcome, "rank">>(url, "POST", {
          errors: f.errors.map((e) => ({ pageNo: steps[e.step].page, errorType: e.errorType, surah: e.surah, ayah: e.ayah, word: e.word })),
          hesitations: f.hesitations.map((h) => ({ faceNo: steps[h.step].page, surah: h.surah, ayah: h.ayah, word: h.word })),
        }, t("failed"));
        return "error" in done ? done.error : { rank: done.data.rank, next: "DRAW", penalty: 0 };
      },
    });
  };

  const settle = (r: HasadCaseRow, decision: "APPROVED" | "REJECTED", note?: string) =>
    act(`/api/approvals/stage-transitions/${r.approvalId}`, "POST", { decision, note }, decision === "APPROVED" ? fill(t("approved"), { name: r.name }) : t("done"));
  const confirmAsk = async () => {
    const { kind, row } = ask!;
    const ok = kind === "reject" ? await settle(row, "REJECTED", reason.trim()) : await act(`/api/hasad/cases/${row.id}`, "DELETE", undefined, t("done"));
    if (ok) setReason("");
    setAsk(null);
  };

  const today = makkahDayDate(new Date());
  const waited = (day: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  const due = data?.due.filter((r) => r.approvalId === null) ?? [];
  const waiting = data?.due.filter((r) => r.approvalId !== null) ?? [];
  const tabs = TABS.filter((x) => data?.isManager || !MANAGER_TABS.includes(x));
  const shownTab = tabs.includes(tab) ? tab : "DUE";
  const count: Partial<Record<Tab, number>> = { DUE: due.length, APPROVAL: waiting.length };
  const results = (data?.recent ?? []).filter((r) => (filter === "ALL" || r.kind === filter) && (verdict === "ALL" || (r.rank === "FAIL") === (verdict === "FAILED")));

  const kinds = (rows: { kind: string | null }[]) => (
    <div className={c.chips} role="group" aria-label={t("title")}>
      {(["ALL", ...CASE_KINDS] as const).map((k) => (
        <button key={k} type="button" className={`${c.chip} ${s.tall}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{t(`k${k}`)} <b>{n(k === "ALL" ? rows.length : rows.filter((r) => r.kind === k).length)}</b></button>
      ))}
    </div>
  );
  const head = (r: { name: string; circle: string }, line: string) => <div className={s.grow}><b className={s.who}>{r.name}</b><small className={s.note}>{r.circle}{line && ` · ${line}`}</small></div>;
  const attempt = (no: number) => <span className={s.pill}>{fill(t("attemptOf"), { a: n(no), b: n(MAX_ATTEMPTS) })}</span>;

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/hasad" title={t("title")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("title") }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {!data && !failed && <Skeleton height={320} />}
      {data && session && <Session key={session.name + session.scope} {...session} />}
      {data && !session && (
        <>
          {error && <p className={c.error} role="alert">{error}</p>}
          {notice && <p className={c.note} role="status" style={{ marginBottom: 12 }}>{notice}</p>}
          <div className={s.tabs} role="tablist" aria-label={t("title")}>
            {tabs.map((x) => <button key={x} type="button" role="tab" aria-selected={shownTab === x} onClick={() => { setTab(x); setNotice(null); }}>{t(`tab${x}`)}{!!count[x] && <b>{n(count[x]!)}</b>}</button>)}
          </div>

          {shownTab === "DUE" && (
            <>
              {(data.canEmergency || data.isManager) && (
                <div className={s.actions}>
                  {data.canEmergency && <button type="button" className={c.btnPrimary} onClick={() => setDialog("emergency")}>⚡ {t("emergency")}</button>}
                  {data.isManager && <button type="button" className={c.btn} onClick={() => setDialog("settings")}>⚙ {t("settings")}</button>}
                </div>
              )}
              {data.letters.map((l) => (
                <section key={`${l.studentId}-${l.on}`} className={`${s.card} ${s.letter}`} data-testid="letter"><b>{t("lettersTitle")}</b><p>{fill(t("letter"), { name: l.name })}</p><small className={s.note}>{l.circle} · {hijriDayMonth(l.on, locale)}</small></section>
              ))}
              {kinds(due)}
              <p className={s.note} style={{ marginBottom: 10 }}>{t("dueNote")}</p>
              {due.filter((r) => filter === "ALL" || r.kind === filter).length === 0 && <p className={c.empty}>{t("dueEmpty")}</p>}
              <div className={s.list}>
                {due.filter((r) => filter === "ALL" || r.kind === filter).map((r) => {
                  const days = waited(r.dueOn);
                  return (
                    <section key={r.id} className={s.card} data-testid="due">
                      <div className={s.top}>{head(r, r.label ? td(r.label) : "")}{attempt(r.attemptNo)}</div>
                      <div className={s.badges}>
                        <span className={`${s.pill} ${s.kind}`} data-kind={r.kind}>{t(`k${r.kind}`)}</span>
                        <span className={`${s.pill} ${days > 0 ? s.wait : s.good}`}>{days > 0 ? fill(t("dueSince"), { n: n(days) }) : t("dueToday")}</span>
                        {r.absentToday ? <span className={`${s.pill} ${s.wait}`}>{t("absentToday")}</span> : r.absences > 0 && <span className={s.pill}>{fill(t("absences"), { n: n(r.absences) })}</span>}
                      </div>
                      {r.progress && (
                        <><div className={s.bar}><i style={{ width: `${(r.progress.done / r.progress.total) * 100}%` }} /></div><p className={s.note}>{fill(t("heardOf"), { a: n(r.progress.done), b: n(r.progress.total) })}</p></>
                      )}
                      <div className={s.actions} style={{ margin: 0 }}>
                        {r.canStart ? (
                          <>
                            <button type="button" className={`${c.btn} ${s.go}`} disabled={busy} onClick={() => void startCase(r)}>{t(r.progress ? "resume" : "start")}</button>
                            {!r.absentToday && <button type="button" className={c.btn} disabled={busy} onClick={() => void act(`/api/hasad/cases/${r.id}`, "POST", { action: "absent" }, t("absentSaved"))}>{t("absent")}</button>}
                          </>
                        ) : <span className={s.note}>{t("neutralOnly")}</span>}
                        {r.canCancel && <button type="button" className={c.btn} disabled={busy} onClick={() => setAsk({ kind: "cancel", row: r })}>{t("cancelCase")}</button>}
                      </div>
                    </section>
                  );
                })}
              </div>
            </>
          )}

          {shownTab === "APPROVAL" && (
            <>
              <p className={s.note} style={{ marginBottom: 10 }}>{t("approvalNote")}</p>
              {waiting.length === 0 && <p className={c.empty}>{t("approvalEmpty")}</p>}
              <div className={s.list}>
                {waiting.map((r) => (
                  <section key={r.id} className={s.card} data-testid="waiting">
                    <div className={s.top}>{head(r, r.label ? td(r.label) : "")}</div>
                    <div className={s.actions} style={{ margin: 0 }}>
                      <button type="button" className={`${c.btn} ${s.go}`} disabled={busy || !r.approvalId} onClick={() => void settle(r, "APPROVED")}>{t("approve")}</button>
                      <button type="button" className={c.btn} disabled={busy || !r.approvalId} onClick={() => setAsk({ kind: "reject", row: r })}>{t("reject")}</button>
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}

          {shownTab === "RESULTS" && (
            <>
              <div className={c.chips} role="group" aria-label={t("tabRESULTS")}>
                {([["ALL", "kALL"], ["PASSED", "passed"], ["FAILED", "failedOnes"]] as const).map(([k, label]) => (
                  <button key={k} type="button" className={`${c.chip} ${s.tall}`} aria-pressed={verdict === k} onClick={() => setVerdict(k)}>{t(label)} <b>{n(data.recent.filter((r) => k === "ALL" || (r.rank === "FAIL") === (k === "FAILED")).length)}</b></button>
                ))}
              </div>
              {kinds(data.recent)}
              {results.length === 0 && <p className={c.empty}>{t("resultsEmpty")}</p>}
              <div className={s.list}>{results.map((r) => <ResultCard key={r.id} r={r} head={head(r, `${td(r.label)} · ${hijriDayMonth(r.on, locale)}`)} attempt={r.kind && r.kind !== "DRAW" ? attempt(r.attemptNo) : null} />)}</div>
            </>
          )}

          {shownTab === "SEASONS" && <Seasons seasons={data.seasons} circles={data.circles} onChanged={say} />}
          {shownTab === "BACKLOG" && <Backlog onHeld={(k) => say(fill(t("held"), { n: n(k) }))} />}
          {shownTab === "DRAW" && <><p className={s.note} style={{ marginBottom: 10 }}>{t("drawNote")}</p><Draw circles={data.circles} isManager={data.isManager} busy={busy} onStart={(...a) => void startDraw(...a)} /></>}

          {data.isManager && <SettingsDialog open={dialog === "settings"} settings={data.settings} delegates={data.delegates} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); say(t("done")); }} />}
          {dialog === "emergency" && <EmergencyDialog onClose={() => setDialog(null)} onStarted={(name) => { setDialog(null); say(fill(t("emergencyDone"), { name })); }} />}
          <Modal open={ask !== null} onClose={() => setAsk(null)} title={t(ask?.kind === "reject" ? "reject" : "cancelCase")} footer={<>
            <button type="button" className={c.btnDanger} disabled={busy || (ask?.kind === "reject" && !reason.trim())} onClick={() => void confirmAsk()}>{t(ask?.kind === "reject" ? "reject" : "cancelCase")}</button>
            <button type="button" className={c.btn} onClick={() => setAsk(null)}>{t("back")}</button>
          </>}>
            <label className={c.field}>{fill(t(ask?.kind === "reject" ? "rejectAsk" : "cancelCaseAsk"), { name: ask?.row.name ?? "" })}
              {ask?.kind === "reject" && <textarea value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
            </label>
          </Modal>
        </>
      )}
    </AppShell>
  );
}

function ResultCard({ r, head, attempt }: { r: HasadRecentRow; head: React.ReactNode; attempt: React.ReactNode }) {
  const t = useT("hasad");
  return (
    <section className={s.card} data-testid="recent">
      <div className={s.top} style={{ marginBottom: 6 }}>{head}<span className={`${s.pill} ${r.rank === "FAIL" ? s.bad : s.good}`}>{t(r.rank === "FAIL" ? "gFAIL" : r.rank === "PASS" ? "gPASS" : "gEXCELLENT")}</span></div>
      <div className={s.badges}>{r.kind && <span className={`${s.pill} ${s.kind}`} data-kind={r.kind}>{t(`k${r.kind}`)}</span>}{attempt}</div>
    </section>
  );
}
