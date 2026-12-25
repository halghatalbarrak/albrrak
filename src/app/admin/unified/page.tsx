"use client";

import { AbsenceReviewBanner } from "@/components/AbsenceReviewBanner";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { useListPlace } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import { apiFetch } from "@/lib/api-fetch";
import { overlayMarks, readMarks } from "@/lib/attendance-queue";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { AppShell, EmptyState, Skeleton } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";

import type { Circle, DayLock, GrantItem, MarkAttFn, PanelDetail, PointValues, PostFn, Student, UploadInfo } from "./_types";
import { useAttendanceQueue } from "./_useAttendanceQueue";
import { AutoAssignMissingBtn } from "./_AutoAssignMissingBtn";
import { BulkCorrectDialog } from "./_BulkCorrectDialog";
import type { KhatmResult } from "@/server/estimate-khatm";
import { StudentList } from "./_List";
import { isHere, signed } from "./_lib";
import { StudentPanel } from "./_StudentPanel";
import { SubstituteNotices } from "@/components/SubstituteNotices";
import { Summary } from "./_Summary";
import c from "./unified.module.css";
import { NoClassNotice } from "@/components/NoClassNotice";
import type { NoClass } from "@/server/class-days";

interface Board {
  noClass?: NoClass | null;
  students: Student[];
  absentDefault?: boolean;
  dayLock?: DayLock;
  pointValues?: PointValues;
  upload?: UploadInfo | null;
}
type Tone = "ok" | "err";

const NO_VALUES: PointValues = {};
const NO_ITEMS: GrantItem[] = [];

/** الشاشة الموحّدة (§١٢): قائمة الطلاب · لوحة الطالب · ملخّص الحلقة. عرضٌ فقط فوق المحرّكات. */
export default function UnifiedPage() {
  const { me } = useMe();
  const t = useT("unified");
  const ts = useT("substitutes");
  const tn = useT("nav");
  const ta = useT("attendance");
  const tl = useT("attendanceLock");
  const locale = useLocale();
  const today = useMemo(() => makkahDayDate(new Date()), []);
  const [picked, setPicked] = useState(today);

  const [circles, setCircles] = useState<Circle[]>([]);
  const [circleId, setCircleId] = useState("");
  // بالإنابة: الحضور والتسميع والرفع وحدها، وليومه. والخادم يرفض ما عداها. واليوم الماضي (past) يُصحَّح حضوره وحده.
  const behalf = circles.find((x) => x.id === circleId)?.substitute;
  const date = behalf ? today : picked;
  const past = date !== today;
  const [board, setBoard] = useState<Board | null>(null);
  const [items, setItems] = useState<GrantItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [selected, setSelected] = useState<string | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: Tone } | null>(null);
  const [details, setDetails] = useState<ReadonlyMap<string, PanelDetail>>(new Map());
  const [detailLoading, setDetailLoading] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [checked, setChecked] = useState<ReadonlySet<string> | null>(null);
  const [bulkItem, setBulkItem] = useState("");
  const [khatm, setKhatm] = useState<ReadonlyMap<string, KhatmResult> | null>(null);
  const [showBulkCorrect, setShowBulkCorrect] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  // رقم آخر تأشير حضور: ردُّ قراءةٍ بدأت قبله قديمٌ فلا يمحو ما أشّره المعلّم بعدها.
  const edits = useRef(0);
  // الحلقة واليوم المعروضان الآن: ردٌّ لغيرهما وصل متأخّراً فيُهمل.
  const shown = useRef("");
  const loaded = useRef("");

  const students = board?.students ?? null;
  const roles = me?.roles ?? [];
  const isAdmin = roles.includes("CIRCLE_MANAGER") || roles.includes("SUPER_ADMIN");
  const say = useCallback((text: string, tone: Tone = "ok") => setToast({ text, tone }), []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.tone === "ok" ? 2500 : 6000);
    return () => clearTimeout(id);
  }, [toast]);

  // الطالب المفتوح في الرابط، فزرّ الرجوع في الجوال يعيد إلى القائمة.
  useEffect(() => {
    const read = () => setSelected(new URLSearchParams(window.location.search).get("student"));
    read();
    const mq = window.matchMedia("(max-width: 899px)");
    const onSize = () => setNarrow(mq.matches);
    onSize();
    window.addEventListener("popstate", read);
    mq.addEventListener("change", onSize);
    return () => { window.removeEventListener("popstate", read); mq.removeEventListener("change", onSize); };
  }, []);

  useListPlace(narrow && !!selected);

  const select = useCallback((id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("student", id);
    else url.searchParams.delete("student");
    // متزامنٌ مع فتح اللوحة: رجوعٌ سريعٌ بعد الضغط يعود إلى القائمة، لا إلى ما قبل الصفحة.
    if (narrow && id && !new URLSearchParams(window.location.search).get("student")) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, [narrow]);

  const load = useCallback(async (cid: string) => {
    const seq = edits.current;
    const want = `${cid}|${date}`;
    shown.current = want;
    const res = await apiFetch(`/api/circles/${cid}/unified?date=${date}`).catch(() => null);
    if (shown.current !== want) return;
    if (!res) { if (loaded.current === want) say(t("noNetwork"), "err"); else setStatus("error"); return; }
    loaded.current = want;
    if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
    if (!res.ok) { setStatus("error"); return; }
    const next = (await res.json()) as Board;
    if (seq !== edits.current || shown.current !== want) return;
    setBoard({ ...next, students: overlayMarks(next.students, readMarks(), cid, date) });
    setStatus("ready");
  }, [date, say, t]);
  const queue = useAttendanceQueue(() => { say(ta("synced")); if (circleId) void load(circleId); });

  const loadDetail = useCallback(async (studentId: string, program: string | null) => {
    setDetailLoading((p) => new Set(p).add(studentId));
    const res = await apiFetch(`/api/students/${studentId}/unified-panel?date=${date}&program=${program ?? ""}`).catch(() => null);
    if (res?.ok) {
      const d = (await res.json()) as PanelDetail;
      if (shown.current.endsWith(`|${date}`)) setDetails((p) => new Map(p).set(studentId, d));
    }
    setDetailLoading((p) => { const n = new Set(p); n.delete(studentId); return n; });
  }, [date]);

  useEffect(() => {
    void (async () => {
      const res = await apiFetch("/api/attendance/circles");
      if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
      if (!res.ok) { setStatus("error"); return; }
      // البنود لا تحجز ظهور القائمة.
      void apiFetch("/api/economy/grant")
        .then(async (r) => { if (r.ok) setItems(((await r.json()) as { items?: GrantItem[] }).items ?? []); })
        .catch(() => {});
      const list = ((await res.json()) as { circles?: Circle[] }).circles ?? [];
      setCircles(list);
      if (!list.length) { setStatus("ready"); return; }
      const wanted = new URLSearchParams(window.location.search).get("circle");
      setCircleId((list.find((x) => x.id === wanted) ?? list[0]).id);
    })();
  }, []);
  useEffect(() => { if (circleId) void load(circleId); }, [circleId, load]);

  // على الشاشة الواسعة لوحة الطالب ظاهرةٌ دائماً، فيُفتح أوّل طالب.
  useEffect(() => {
    if (!narrow && !selected && students?.length) setSelected(students[0].studentId);
  }, [narrow, selected, students]);

  const index = students?.findIndex((s) => s.studentId === selected) ?? -1;
  const cur = index >= 0 && !board?.noClass ? students![index] : null;
  const curId = cur?.studentId;
  const curProgram = cur?.program ?? null;
  const known = curId && !past ? details.has(curId) : true;
  useEffect(() => {
    if (curId && !known) void loadDetail(curId, curProgram);
  }, [curId, curProgram, known, loadDetail]);

  const patch = (ids: readonly string[], attendanceStatus: string | null) => {
    edits.current++;
    setBoard((b) => b && { ...b, students: b.students.map((s) => (ids.includes(s.studentId) ? { ...s, attendanceStatus } : s)) });
  };

  const failText = async (res: Response): Promise<{ error?: string; key?: string }> => res.json().catch(() => ({}));

  // التأشير متفائل: الزرّ يتغيّر قبل ردّ الخادم، ويعود إن رُفض.
  const markAtt: MarkAttFn = async (studentId, next) => {
    if (pending.has(studentId)) return;
    const prev = students?.find((s) => s.studentId === studentId)?.attendanceStatus ?? null;
    setPending((p) => new Set(p).add(studentId));
    patch([studentId], next);
    const res = await apiFetch(`/api/circles/${circleId}/mark-attendance`, { method: "POST", body: { studentId, status: next, date } }).catch(() => null);
    if (res?.ok) {
      queue.forget([studentId], date);
      say(t("attSaved"));
      void load(circleId);
    } else if (!res && queue.keep([{ circleId, studentId, date, status: next }])) {
      say(ta("offlineSaved"));
    } else {
      patch([studentId], prev);
      say((res && (await failText(res)).error) ?? t("saveFailed"), "err");
    }
    setPending((p) => { const n = new Set(p); n.delete(studentId); return n; });
  };

  const post: PostFn = async (url, body, okMsg, studentId) => {
    const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
    if (!res) { say(t("noNetwork"), "err"); return { ok: false, error: t("noNetwork") }; }
    if (!res.ok) {
      const j = await failText(res);
      const error = j.error ?? t("saveFailed");
      say(error, "err");
      return { ok: false, error, key: j.key };
    }
    say(okMsg);
    await load(circleId);
    // تفاصيل الطالب تُقرأ من جديد، وتبقى القديمة معروضةً حتّى تصل.
    if (studentId) void loadDetail(studentId, students?.find((s) => s.studentId === studentId)?.program ?? null);
    return { ok: true };
  };

  const grantManual = async (studentId: string, pointItemId: string): Promise<{ granted: boolean } | null> => {
    const res = await apiFetch(`/api/students/${studentId}/grant-manual`, { method: "POST", body: { pointItemId, date } }).catch(() => null);
    if (!res?.ok) { say((res && (await failText(res)).error) ?? t("saveFailed"), "err"); return null; }
    const r = (await res.json()) as { granted: boolean };
    setDetails((p) => {
      const d = p.get(studentId);
      if (!d) return p;
      const rest = (d.manualGranted ?? []).filter((id) => id !== pointItemId);
      return new Map(p).set(studentId, { ...d, manualGranted: r.granted ? [...rest, pointItemId] : rest });
    });
    void load(circleId);
    return r;
  };

  const markAllPresent = async () => {
    const ids = (students ?? []).filter((s) => s.attendanceStatus == null).map((s) => s.studentId);
    if (!ids.length) return;
    patch(ids, "PRESENT");
    const res = await apiFetch(`/api/circles/${circleId}/mark-all-present`, { method: "POST", body: { studentIds: ids, date } }).catch(() => null);
    if (res?.ok) { queue.forget(ids, date); say(t("attSaved")); void load(circleId); }
    else if (!res && queue.keep(ids.map((studentId) => ({ circleId, studentId, date, status: "PRESENT" })))) say(ta("offlineSaved"));
    else { patch(ids, null); say((res && (await failText(res)).error) ?? t("saveFailed"), "err"); }
  };

  const grantBulk = async (studentIds: string[], itemIds: string[]) => {
    let total = 0;
    let failed = false;
    for (const pointItemId of itemIds) {
      const res = await apiFetch("/api/economy/grant-bulk", { method: "POST", body: { studentIds, pointItemId, date } }).catch(() => null);
      if (res?.ok) total += ((await res.json()) as { granted: number }).granted;
      else failed = true;
    }
    if (failed) say(t("saveFailed"), "err");
    else say(fill(t("bulkDone"), { n: num(total, locale) }));
    setDetails(new Map());
    void load(circleId);
  };

  const pickDay = (d: string) => {
    if (!d || d > today || d === date) return;
    setBoard(null); setChecked(null); setKhatm(null); setDetails(new Map()); setPicked(d);
  };
  const requestUnlock = (day: { circleId: string; date: string }) => {
    const reason = window.prompt(tl("unlockReasonPrompt"));
    if (reason?.trim()) void post(`/api/circles/${day.circleId}/attendance/unlock-request`, { date: day.date, reason }, tl("unlockRequested"));
  };

  const toggleKhatm = async () => {
    if (khatm) { setKhatm(null); return; }
    setKhatm(new Map());
    const rows = await Promise.all((students ?? []).map(async (s): Promise<[string, KhatmResult][]> => {
      const res = await apiFetch(`/api/students/${s.studentId}/khatm-estimate`).catch(() => null);
      return res?.ok ? [[s.studentId, (await res.json()) as KhatmResult]] : [];
    }));
    setKhatm((k) => (k ? new Map(rows.flat()) : k));
  };

  const shell = (children: React.ReactNode) => (
    <AppShell roles={roles} userName={me?.name} activeHref="/admin/unified" title={t("title")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbOperate") }, { label: t("title") }]}>
      {!curId && <AbsenceReviewBanner />}
      {children}
    </AppShell>
  );
  if (status === "unauth") return shell(<p>{t("needLogin")}</p>);
  if (status === "loading") return shell(<Skeleton height={320} />);
  if (status === "error") {
    return shell(<p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => { if (circleId) void load(circleId); else window.location.reload(); }}>{t("retry")}</button></p>);
  }
  if (!circles.length) return shell(<><SubstituteNotices /><EmptyState title={t("noCircles")} /></>);

  const uniform = items.filter((i) => i.requiresPresent).map((i) => i.id);
  const presentIds = (students ?? []).filter(isHere).map((s) => s.studentId);
  const khatmDay = (id: string) => { const k = khatm?.get(id); return k?.kind === "DATE" ? k.date : "9999"; };
  const sorted = students && khatm
    ? [...students].sort((a, b) => khatmDay(a.studentId).localeCompare(khatmDay(b.studentId)))
    : students;
  const at = sorted?.findIndex((s) => s.studentId === curId) ?? -1;
  const go = (step: number) => (at >= 0 && sorted?.[at + step] ? () => select(sorted[at + step].studentId) : undefined);
  const tool = (label: string, onClick: () => void, extra: { pressed?: boolean; testId?: string } = {}) => (
    <button type="button" className={c.btn} aria-pressed={extra.pressed} data-testid={extra.testId} onClick={() => { onClick(); if (menu.current) menu.current.open = false; }}>{label}</button>
  );

  return shell(
    <div className={`${c.wrap} ${narrow && cur ? c.open : ""}`}>
      <SubstituteNotices />
      <div className={c.top}>
        <div className={c.tabs}>
          {circles.map((x) => (
            <button key={x.id} type="button" aria-pressed={x.id === circleId} className={`${c.tab} ${x.id === circleId ? c.tabOn : ""}`}
              onClick={() => { if (x.id === circleId) return; setBoard(null); setChecked(null); setKhatm(null); setCircleId(x.id); select(null); }}>{x.nameAr}{x.substitute && <small> · {ts("onBehalf")}</small>}</button>
          ))}
        </div>
        <div className={c.acts}>
          {!behalf && <input type="date" className={c.btn} aria-label={ta("date")} data-testid="day-pick" value={date} max={today} onChange={(e) => pickDay(e.target.value)} />}
          {past && <button type="button" className={c.btn} data-testid="day-today" onClick={() => pickDay(today)}>{t("today")}</button>}
          {!behalf && <Link className={c.btn} data-testid="add-student-btn" href={`/admin/students/new?circle=${circleId}`}>{t("addStudentBtn")}</Link>}
          {!behalf && <Link className={c.btn} href={`/admin/circles/${circleId}/weakness`}>{t("weaknessCircle")}</Link>}
          <button type="button" className={c.btn} disabled={!!board?.noClass || !students?.some((s) => s.attendanceStatus == null)} onClick={() => void markAllPresent()}>{t("allPresent")}</button>
          {!behalf && <details className={c.more} ref={menu}>
            <summary className={c.btn} data-testid="more-tools">{t("moreTools")}</summary>
            <div className={c.menu}>
              {!past && tool(t(checked ? "bulkCancel" : "bulkSelect"), () => { setChecked(checked ? null : new Set()); setBulkItem(""); }, { pressed: !!checked })}
              {!past && uniform.length > 0 && presentIds.length > 0 && tool(t("grantUniform"), () => void grantBulk(presentIds, uniform), { testId: "grant-uniform-btn" })}
              {tool(t("khatmSort"), () => void toggleKhatm(), { pressed: !!khatm, testId: "khatm-sort-btn" })}
              {isAdmin && !!students?.length && tool(t("bulkFixTitle"), () => setShowBulkCorrect(true), { testId: "bulk-correct-positions-btn" })}
              <Link className={c.btn} data-testid="open-arifs" href={`/admin/arifs?circle=${circleId}`}>{tn("tabArifs")}</Link>
            </div>
          </details>}
        </div>
      </div>

      {queue.pending.count > 0 && (
        <div className={`${c.notice} ${c.hideOpen}`} data-testid="attendance-pending" style={{ marginBottom: 12 }}>
          <button type="button" className={c.btn} onClick={() => void queue.flush()}>{fill(ta("syncPending"), { n: num(queue.pending.count, locale) })}</button>
          {queue.pending.locked.map((d) => (
            <p key={`${d.circleId}|${d.date}`} style={{ margin: "8px 0 0" }}>
              <b>{tl("offlineLockedBadge")}</b> · {circles.find((x) => x.id === d.circleId)?.nameAr} · {bothCalendars(d.date, locale)}. {tl("offlineLockedHint")}{" "}
              <button type="button" className={c.btn} onClick={() => requestUnlock(d)}>{tl("requestUnlock")}</button>
            </p>
          ))}
        </div>
      )}
      {past && <p className={`${c.notice} ${c.hideOpen}`} data-testid="past-day" style={{ marginBottom: 12 }}>{fill(t("pastDay"), { date: bothCalendars(date, locale) })}</p>}
      {behalf && (
        <p className={c.notice} data-testid="substitute-bar" style={{ marginBottom: 12 }}>
          {fill(ts("onBehalfBar"), { teacher: behalf.teacherName, from: bothCalendars(behalf.startsOn, locale), to: bothCalendars(behalf.endsOn, locale) })}
        </p>
      )}
      <div className={c.hideOpen}>
        {!behalf && !past && <AutoAssignMissingBtn students={students} circleId={circleId} onDone={() => void load(circleId)} />}
        {checked && (
          <div className={c.bulk}>
            <span>{fill(t("bulkCount"), { n: num(checked.size, locale) })}</span>
            <select aria-label={t("bulkPick")} value={bulkItem} onChange={(e) => setBulkItem(e.target.value)}>
              <option value="">{t("bulkPick")}</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.nameAr} {signed(i.value, locale)}</option>)}
            </select>
            <button type="button" className={c.btnPrimary} disabled={!checked.size || !bulkItem}
              onClick={() => { const ids = [...checked]; setChecked(null); void grantBulk(ids, [bulkItem]); }}>{t("bulkGrant")}</button>
          </div>
        )}
      </div>

      {!sorted ? <Skeleton height={320} /> : board?.noClass ? <NoClassNotice noClass={board.noClass} /> : (
        <div className={c.grid}>
          <StudentList
            students={sorted} details={details} date={date} selected={selected} checked={checked} pending={pending} khatm={khatm}
            onPick={(s) => {
              if (checked) setChecked((p) => { const n = new Set(p); if (!n.delete(s.studentId)) n.add(s.studentId); return n; });
              else select(s.studentId);
            }}
          />
          <section className={c.panelBox}>
            {cur ? (
              <StudentPanel
                key={`${cur.studentId}|${date}`} s={cur} past={past} circleId={circleId} circleName={circles.find((x) => x.id === circleId)?.nameAr ?? ""} date={date} items={behalf ? NO_ITEMS : items} behalf={!!behalf}
                values={board?.pointValues ?? NO_VALUES} absentDefault={!!board?.absentDefault} post={post}
                detail={details.get(cur.studentId) ?? null} detailLoading={detailLoading.has(cur.studentId)}
                markAtt={markAtt} isPending={pending.has(cur.studentId)} grantManual={grantManual}
                canCorrectPosition={isAdmin} currentUserId={me?.userId ?? ""}
                onBack={() => select(null)} onPrev={go(-1)} onNext={go(1)}
              />
            ) : <div className={`${c.card} ${c.empty}`}>{t(sorted.length ? "pickStudent" : "noStudents")}</div>}
          </section>
          <Summary students={sorted} details={details} date={date} lock={board?.dayLock ?? null} upload={board?.upload ?? null} circleId={circleId} post={post} behalf={!!behalf} />
        </div>
      )}

      {toast && <div role="status" className={`${c.toast} ${toast.tone === "err" ? c.toastBad : ""}`}>{toast.text}</div>}
      {showBulkCorrect && students && (
        <BulkCorrectDialog students={students} circleId={circleId} onDone={() => { setDetails(new Map()); void load(circleId); }} onClose={() => setShowBulkCorrect(false)} />
      )}
    </div>,
  );
}
