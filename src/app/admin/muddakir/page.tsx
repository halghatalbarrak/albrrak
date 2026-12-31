"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import type { HafizRow, SupervisorRow } from "@/server/muddakir-enrollment";
import { Arrow } from "@/components/ui/Arrow";
import { AppShell, Modal, Skeleton, ui } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { DeputyNotices } from "@/components/DeputyNotices";
import { TrialAlerts } from "@/components/Trial";
import { useMuddakirText } from "@/i18n/useMuddakirText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { trackKey } from "@/lib/muddakir-track-key";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { EnrollSheet, type EnrollPrefill, type Post } from "./_EnrollSheet";
import { HafizCard, type HafizAct } from "./_HafizCard";
import { PositionDialog } from "./PositionDialog";
import s from "./huffaz.module.css";

// صفحة الحفّاظ: المدير يُلحق ويُسند ويعلّق، والمشرف يرى حفّاظه للقراءة. الصلاحيّة مفروضةٌ في الخادم.

interface Payload { canManage: boolean; /** الإداريّ ينقل بلا اعتماد. */ canMove?: boolean; hafiz: HafizRow[]; supervisors: SupervisorRow[]; tracks?: number[] }

const FILTERS = {
  all: { label: "fAll", of: () => true },
  none: { label: "fNoSupervisor", of: (h: HafizRow) => !h.supervisorId && !h.paused },
  paused: { label: "fPaused", of: (h: HafizRow) => !!h.paused },
} as const;
type Filter = keyof typeof FILTERS;

export default function MuddakirAdminPage() {
  const t = useT("muddakir"), tn = useT("muddakirNotices");
  const locale = useLocale();
  const { supervisorLoadLabel } = useMuddakirText();
  const { me } = useMe();
  const [data, setData] = useState<Payload | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [prefill, setPrefill] = useState<EnrollPrefill | null>(null);
  const [asked, setAsked] = useState<{ what: "position" | "supervisor" | "track" | "pause"; hafiz: HafizRow } | null>(null);
  const [reason, setReason] = useState("");

  // من «فتح نموذج الإلحاق» في صفحة الطلبات، ومن «بلا مشرف» في النظرة العامّة.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const studentId = q.get("prefill_studentId"), f = q.get("filter");
    if (studentId) { setPrefill({ studentId, track: Number(q.get("prefill_track")) || null, supervisorId: q.get("prefill_supervisorId") ?? "" }); setEnrolling(true); }
    if (f && f in FILTERS) setFilter(f as Filter);
  }, []);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/muddakir").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setStatus("unauth"); return; }
    if (!res?.ok) { setStatus("error"); return; }
    setData((await res.json()) as Payload);
    setStatus("ready");
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** يعيد نصّ الخطأ، أو null إن نجح. */
  const post: Post = async (body, okMsg, url = "/api/muddakir") => {
    setMsg(null);
    const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
    if (!res?.ok) return ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("genericError");
    setMsg({ text: okMsg });
    await load();
    return null;
  };
  const send = async (body: Record<string, unknown>, okMsg: string, url?: string) => {
    setBusy(true);
    const problem = await post(body, okMsg, url);
    setBusy(false);
    if (problem) setMsg({ text: problem, bad: true });
    setAsked(null);
  };
  const act = (h: HafizRow) => (what: HafizAct) => {
    const studentId = h.studentId;
    if (what === "mode") void send({ action: "mode", studentId, mode: h.mode === "ACTIVE" ? "REVIEW_ONLY" : "ACTIVE" }, t("saved"));
    else if (what === "tilawa") void send({ action: "toggle-tilawa", studentId, tilawaEnabled: !h.tilawaEnabled }, t("saved"));
    else if (what === "return") void send({ action: "return", studentId }, fill(t("returnDone"), { name: h.name }));
    else { setReason(""); setAsked({ what, hafiz: h }); }
  };

  if (status === "unauth")
    return (
      <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12 }}>
        <p>{t("needLogin")}</p>
        <a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{t("login")}</a>
      </main>
    );

  const canManage = data?.canManage ?? false, moves = !canManage && !!data?.canMove;
  const expels = !!me?.roles?.some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER");
  const all = data?.hafiz ?? [];
  const q = normalizeArabic(search);
  const shown = all.filter((h) => FILTERS[filter].of(h) && (!q || normalizeArabic(h.name).includes(q)));

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name} activeHref="/admin/muddakir"
      title={t("adminTitle")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("adminTitle") }]}>
      <DeputyNotices /><TrialAlerts />
      {msg && <p role={msg.bad ? "alert" : "status"} className={msg.bad ? c.error : c.note} style={{ marginBottom: 12 }}>{msg.text}</p>}
      {status === "error" && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {!data ? status === "loading" && <Skeleton height={320} /> : (
        <div className={canManage ? s.page : undefined}>
          {!canManage && <p className={c.sub} style={{ marginTop: 0 }}>{moves ? tn("adminMoves") : t("readOnlyView")}</p>}
          <div className={`${c.head} ${s.search}`}>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("hafizSearch")} aria-label={t("hafizSearch")} />
            {canManage && <Link className={`${c.link} ${s.link}`} href="/admin/muddakir/import">{t("importLink")} <Arrow /></Link>}
          </div>
          {canManage && (
            <div className={`${c.chips} ${s.chips}`}>
              {(Object.keys(FILTERS) as Filter[]).map((f) => (
                <button key={f} type="button" className={c.chip} aria-pressed={f === filter} onClick={() => setFilter(f)}>{t(FILTERS[f].label)} <b>{num(all.filter(FILTERS[f].of).length, locale)}</b></button>
              ))}
            </div>
          )}
          {shown.length === 0 ? <p className={c.empty}>{t(all.length ? "hafizNoMatch" : "noHafizYet")}</p> : (
            <ul className={s.list}>
              {shown.map((h) => (
                <HafizCard key={h.studentId} hafiz={h} open={openId === h.studentId} onToggle={() => setOpenId(openId === h.studentId ? null : h.studentId)} act={canManage || moves ? act(h) : null} moves={moves} busy={busy} expels={expels} />
              ))}
            </ul>
          )}
          {canManage && <button type="button" className={s.fab} onClick={() => { setPrefill(null); setEnrolling(true); }}>+ {t("enrollNew")}</button>}
        </div>
      )}

      {canManage && enrolling && <EnrollSheet prefill={prefill} tracks={data!.tracks?.length ? data!.tracks : [1, 2, 3]} supervisors={data!.supervisors} post={post} onClose={() => setEnrolling(false)} />}
      {asked?.what === "position" && (
        <PositionDialog hafiz={asked.hafiz} onClose={() => setAsked(null)} onSaved={(text) => { setAsked(null); void load().then(() => setMsg({ text })); }} />
      )}
      {asked?.what === "supervisor" && (
        <Modal open sheet onClose={() => setAsked(null)} title={`${t("supervisorSet")} · ${asked.hafiz.name}`}>
          <div className={s.pick}>
            {data!.supervisors.length === 0 && <p style={{ margin: 0 }}>{t("supervisorsNoneYet")}</p>}
            {moves && !asked.hafiz.supervisorId && <p style={{ margin: 0, lineHeight: 1.8 }}>{tn("firstByRequest")}</p>}
            {data!.supervisors.map((x) => {
              const now = x.id === asked.hafiz.supervisorId;
              return (
                <button key={x.id} type="button" className={now ? c.btnPrimary : c.btn} aria-pressed={now} disabled={busy || x.full || now}
                  onClick={() => void send({ action: "assign", studentId: asked.hafiz.studentId, supervisorId: x.id }, t(moves && !asked.hafiz.supervisorId ? "savedAsRequest" : "supervisorAssigned"))}>
                  <span>{x.name}</span><span>{x.full && !now ? t("supervisorFull") : x.admin ? fill(tn("adminLoad"), { n: num(x.load, locale) }) : supervisorLoadLabel(x.load, x.max)}</span>
                </button>
              );
            })}
            {canManage && <Link className={`${c.link} ${s.link}`} href="/admin/muddakir/supervisors">{t("supervisorsAdd")} <Arrow /></Link>}
          </div>
        </Modal>
      )}
      {asked?.what === "track" && (
        <Modal open sheet onClose={() => setAsked(null)} title={`${tn("change")} · ${asked.hafiz.name}`}>
          <div className={s.pick}>
            <p style={{ margin: 0, lineHeight: 1.8 }}>{tn("changeNote")}</p>
            {(data!.tracks?.length ? data!.tracks : [1, 2, 3]).map((x) => {
              const next = x === (asked.hafiz.pendingTrack ?? asked.hafiz.track);
              return (
                <button key={x} type="button" className={next ? c.btnPrimary : c.btn} aria-pressed={next} disabled={busy || next}
                  onClick={() => void send({ action: "set", studentId: asked.hafiz.studentId, track: x }, fill(tn("changed"), { name: asked.hafiz.name }), "/api/muddakir/track")}>
                  <span>{t(trackKey(x))}</span>{x === asked.hafiz.track && <span>{tn("now")}</span>}
                </button>
              );
            })}
          </div>
        </Modal>
      )}
      {asked?.what === "pause" && (
        <Modal open sheet onClose={() => setAsked(null)} title={`${t("pauseBtn")} · ${asked.hafiz.name}`}
          footer={<>
            <button type="button" className={c.btnPrimary} style={{ minHeight: 44 }} disabled={busy} onClick={() => void send({ action: "pause", studentId: asked.hafiz.studentId, reason }, fill(t("pauseDone"), { name: asked.hafiz.name }))}>{t("pauseBtn")}</button>
            <button type="button" className={c.btn} style={{ minHeight: 44 }} onClick={() => setAsked(null)}>{t("cancel")}</button>
          </>}>
          <div className={s.form}>
            <p style={{ margin: 0, lineHeight: 1.8 }}>{t("pauseNote")}</p>
            <label className={c.field}>{t("pauseReason")}<input type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          </div>
        </Modal>
      )}
    </AppShell>
  );
}
