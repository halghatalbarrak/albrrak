"use client";

import { useDataText } from "@/i18n/useDataText";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Skeleton } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num, percent } from "@/lib/ui-format";
import { KhatmCard } from "@/components/Khatm";
import type { KhatmResult } from "@/server/estimate-khatm";
import { isHere, signed, type Result } from "./_lib";
import type { Grade, GrantItem, MarkAttFn, PanelDetail, PointValues, PostFn, Student } from "./_types";
import { ConsolidationRow } from "./_ConsolidationRow";
import { CorrectPosition } from "./_CorrectPosition";
import { HifzCard, type HifzSave } from "./_HifzCard";
import { NotesSection } from "./_NotesSection";
import { QuickPick } from "./_QuickPick";
import { QaidahPanel } from "./_QaidahPanel";
import { TrackAssignInline } from "./_TrackAssignInline";
import c from "./unified.module.css";

/** الأزرار الخمسة وحدث نقاط كلٍّ منها. «مستأذن» طلبٌ لمحرّك العذر، ولا حدث له (صفر). */
const ATTENDANCE: { status: string; event: string | null; on: string }[] = [
  { status: "PRESENT", event: "ATTENDANCE_PRESENT", on: c.onOk },
  { status: "EXCUSED", event: null, on: c.onMid },
  { status: "LATE", event: "ATTENDANCE_LATE", on: c.onLate },
  { status: "ABSENT_UNEXCUSED", event: "ATTENDANCE_ABSENT", on: c.onNo },
  { status: "LEFT_NO_PERMISSION", event: "ATTENDANCE_LEFT_NO_PERMISSION", on: c.onNo },
];
const LATE_MINUTES = [5, 10, 15, 30];
const EXCUSED = ["PRE_EXCUSED", "ABSENT_EXCUSED"];
const BLOCKED = ["hifzStudentStateBlocked", "hifzForMaraqiStudent"];

/** لوحة الطالب: ١ الحضور · ٢ وجهة اليوم · ٣ التقدير · السابق والتالي. تُركَّب من جديد لكلّ طالب (key). */
export function StudentPanel({ s, khatm, circleId, circleName, date, items, values, absentDefault, behalf, post, detail, detailLoading, markAtt, isPending, grantManual, canCorrectPosition, currentUserId, onBack, onPrev, onNext }: {
  s: Student; khatm: KhatmResult | "failed" | undefined; circleId: string; circleName: string; date: string; items: GrantItem[]; values: PointValues; absentDefault: boolean;
  /** يرصد بالإنابة: بلا تحفيزٍ ولا ملاحظاتٍ ولا تعيين مسار. */
  behalf?: boolean;
  post: PostFn;
  detail: PanelDetail | null;
  detailLoading: boolean;
  markAtt: MarkAttFn;
  isPending: boolean;
  grantManual: (studentId: string, pointItemId: string) => Promise<{ granted: boolean } | null>;
  canCorrectPosition: boolean;
  currentUserId: string;
  onBack: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const td = useDataText();
  const t = useT("unified"), tm = useT("maraqi");
  const tn = useT("nav");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const sid = s.studentId;

  const [savingAtt, setSavingAtt] = useState<string | null>(null);
  const [granted, setGranted] = useState<ReadonlySet<string>>(new Set(detail?.manualGranted ?? []));
  const [granting, setGranting] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ hifz?: boolean; tarseekh?: boolean; murajaah?: boolean }>({});
  const [hifzSaving, setHifzSaving] = useState(false);
  const [hifzError, setHifzError] = useState<string | null>(null);

  useEffect(() => { setGranted(new Set(detail?.manualGranted ?? [])); }, [detail?.manualGranted]);

  const here = isHere(s);

  const attend = async (status: string) => {
    if (isPending) return;
    if (status === "EXCUSED") {
      const reason = window.prompt(t("excusePrompt"));
      if (reason?.trim()) void post("/api/attendance/excuse", { studentId: sid, date, reason, kind: "EXCUSE" }, t("excuseSent"), sid);
      return;
    }
    setSavingAtt(status);
    await markAtt(sid, status);
    setSavingAtt(null);
  };

  const saveHifz = async (h: HifzSave) => {
    setHifzError(null);
    setHifzSaving(true);
    const r = await post(`/api/students/${sid}/session`, { kind: "hifz", date, ...h }, t("hifzSaved"), sid);
    setHifzSaving(false);
    if (r.ok) setSaved((p) => ({ ...p, hifz: h.mastered }));
    else setHifzError(r.key && BLOCKED.includes(r.key) ? "BLOCKED" : r.error ?? t("saveFailed"));
  };

  const saveTask = async (kind: "tarseekh" | "murajaah", done: boolean, count: number) => {
    const body = kind === "tarseekh" ? { kind, date, done } : { kind, date, count: done ? count : 0 };
    const r = await post(`/api/students/${sid}/session`, body, t(kind === "tarseekh" ? "tarseekhSaved" : "murajaahSaved"), sid);
    if (r.ok) setSaved((p) => ({ ...p, [kind]: done }));
  };
  const setGrade = (task: "tarseekh" | "murajaah") => async (grade: Grade | null) =>
    (await post(`/api/students/${sid}/session`, { kind: "grade", task, grade, date }, t("gradeSaved"), sid)).ok;
  const extra = async (kind: string) => (await post(`/api/students/${sid}/extra`, { kind, date }, t("extraSaved"), sid)).ok;

  const toggleGrant = async (id: string) => {
    if (granting) return;
    const flip = () => setGranted((p) => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next; });
    setConfirmId(null);
    setGranting(id);
    flip();
    const r = await grantManual(sid, id);
    setGranting(null);
    if (!r) flip();
  };

  const earned = items.filter((i) => i.value > 0 && granted.has(i.id));
  const today = s.todayPoints ?? earned.reduce((a, i) => a + i.value, 0);
  const tone = today > 0 ? c.pos : today < 0 ? c.neg : "";
  const rewards = items.filter((i) => i.value > 0);
  const deductions = items.filter((i) => i.value < 0);
  const hasTasks = s.program === "MARAQI" || s.program === "QAIDAH_MADANIYYAH";
  const programKey = { QAIDAH_MADANIYYAH: "civilBase", MARAQI: "maraqi", MUDDAKIR: "grpMuddakir", WEEKLY: "weekly" }[s.program ?? ""];

  const grantButton = (it: GrantItem) => {
    const on = granted.has(it.id);
    const busy = granting === it.id;
    const bad = it.value < 0;
    const asking = confirmId === it.id;
    const needsPresence = !!it.requiresPresent && !here;
    return (
      <button
        key={it.id} type="button" disabled={!!granting || needsPresence} title={needsPresence ? t("needsPresence") : undefined}
        data-testid={`grant-btn-${it.id}`} data-granted={on ? "true" : undefined} data-loading={busy ? "true" : undefined} aria-pressed={on}
        className={`${c.pr} ${bad ? (on || asking ? c.prBad : "") : on ? c.prOn : ""}`}
        onClick={() => { if (bad && !asking) setConfirmId(it.id); else void toggleGrant(it.id); }}
      >
        {busy ? t("saving") : asking ? t("confirmAsk") : `${on ? "✓ " : ""}${it.nameAr} ${signed(it.value, locale)}`}
      </button>
    );
  };

  const maraqiTasks = (d: PanelDetail): ReactNode => {
    const { newHifz, tarseekh, murajaah, hasTarsikh, hasMuraja } = d.today;
    const slice = murajaah?.todaySlice ?? [];
    const hifz: Result = saved.hifz ?? s.hifzMastered ?? null;
    return (
      <>
        {newHifz?.kind === "HELD" && <p className={c.notice} data-testid="hasad-hold"><b>{t("hifz")}:</b> {tm(newHifz.awaitingApproval ? "heldAwaiting" : "heldForHasad")}</p>}
        {newHifz?.kind === "COMPLETED" && <p className={c.notice}>{t("trackCompleted")}</p>}
        {newHifz?.kind === "NO_TRACK" && !behalf && <TrackAssignInline studentId={sid} post={post} />}
        {newHifz?.bound && (newHifz.kind === "NEW" || newHifz.kind === "REPEAT") && (
          <HifzCard
            studentId={sid} date={date} bound={newHifz.bound} repeat={newHifz.kind === "REPEAT"} active={here} result={hifz} saving={hifzSaving} values={values}
            error={hifzError === "BLOCKED" ? null : hifzError} onSave={(h) => void saveHifz(h)}
          />
        )}
        {hifzError === "BLOCKED" && (
          <div className={c.error} data-testid="hifz-state-blocked-error" style={{ marginBottom: 8 }}>
            {t("stateBlocked")}{" "}
            <Link href={`/admin/students/${sid}/placement`} target="_blank" className={c.btn} data-testid="btn-open-placement">{t("openPlacement")}</Link>
          </div>
        )}
        {hasTarsikh && (
          <ConsolidationRow
            source="TARSEEKH" title={t("tarseekh")} hint={t("tarseekhHint")} bounds={tarseekh} studentId={sid} date={date} active={here}
            result={saved.tarseekh ?? s.tarseekhDone}
            points={{ yes: values.TARSEEKH_DONE, no: values.TARSEEKH_MISSED, extra: values.TARSEEKH_EXTRA }}
            grade={s.tarseekhGrade ?? null} onGrade={setGrade("tarseekh")}
            onDone={(v) => void saveTask("tarseekh", v, tarseekh.length)} onExtra={() => extra("tarseekh")}
          />
        )}
        {hasMuraja && (murajaah?.totalStock === 0
          ? <p className={c.hint}>{t("noReviewStock")}</p>
          : (
            <ConsolidationRow
              source="MURAJAAH" title={t("murajaah")} hint={murajaah?.dayNo ? fill(t("murajaahHint"), { n: n(murajaah.dayNo) }) : t("murajaahHintPlain")}
              bounds={slice} studentId={sid} date={date} active={here}
              result={saved.murajaah ?? s.murajaahDone ?? null}
              points={{ yes: values.MURAJAAH_DONE, no: values.MURAJAAH_MISSED, extra: values.MURAJAAH_EXTRA }}
              grade={s.murajaahGrade ?? null} onGrade={setGrade("murajaah")}
              onDone={(v) => void saveTask("murajaah", v, slice.length)} onExtra={() => extra("murajaah")}
            />
          ))}
      </>
    );
  };

  const qaidah = (body: Record<string, unknown>, msg: string) => void post(`/api/students/${sid}/qaidah-session`, body, t(msg), sid);
  const tasks = !hasTasks ? <p className={c.hint}>{t("noDailyTasks")}</p>
    : !detail ? (detailLoading ? <Skeleton height={180} /> : <p className={c.hint}>{t("detailFailed")}</p>)
      : detail.qaidah ? (
        <QaidahPanel q={detail.qaidah} active={here} values={values}
          onEval={(mastered) => qaidah({ mastered }, "lessonSaved")} onDefer={() => qaidah({ defer: true }, "deferSaved")} />
      )
        : detail.today.status !== "ACTIVE" ? <p className={c.hint}>{t("noDailyTasks")}</p>
            : maraqiTasks(detail);

  return (
    <div className={`${c.card} ${c.panel}`} data-testid="student-inline-card">
      <button type="button" className={`${c.btn} ${c.back}`} data-testid="panel-back" onClick={onBack}>{t("backToList")}</button>

      <KhatmCard khatm={khatm} />
      <div className={c.ph}>
        <span className={c.av} aria-hidden>{s.name.trim().charAt(0)}</span>
        <div style={{ minWidth: 0 }}>
          <h2>{s.name}</h2>
          <div className={c.meta}>
            {programKey && <span className={`${c.pill} ${c.pOk}`}>{tn(programKey)}</span>}
            {s.trackName && <span className={c.pill}>{fill(t("trackPill"), { name: td(s.trackName) })}</span>}
            {s.stageLabel && <span className={c.pill}>{fill(t("stagePill"), { name: td(s.stageLabel) })}</span>}
            <span className={c.pill}>{circleName}</span>
            {s.weeklyPercent != null && Number.isFinite(s.weeklyPercent) && <span className={c.pill}>{fill(t("weekPill"), { pct: percent(s.weeklyPercent, locale) })}</span>}
            {s.deferredToday && <span className={`${c.pill} ${c.pWarn}`}>{t("deferredToday")}</span>}
            {s.attendanceStatus === "LEFT_EARLY" && <span className={`${c.pill} ${c.pWarn}`}>{t("attLEFT_EARLY")}</span>}
          </div>
        </div>
        <div className={c.stats}>
          <div className={c.stat}><span>{t("balance")}</span><b data-testid="student-points">{n(s.points ?? 0)}</b></div>
          <div className={c.stat}><span>{t("today")}</span><b className={tone} data-testid="today-points">{signed(today, locale)}</b></div>
        </div>
      </div>

      <section className={c.sec}>
        <h3><span>{t("secAttendance")}</span><span>{isPending ? t("saving") : t(absentDefault ? "absentDefault" : "pickAttendance")}</span></h3>
        <div className={c.seg}>
          {ATTENDANCE.map(({ status, event, on }) => {
            const active = status === "EXCUSED" ? EXCUSED.includes(s.attendanceStatus ?? "") : s.attendanceStatus === status;
            const points = event ? values[event] : 0;
            return (
              <button
                key={status} type="button" disabled={isPending} data-testid={`att-btn-${status}`} aria-pressed={active}
                data-active={active ? "true" : undefined} data-saving={savingAtt === status ? "true" : undefined}
                className={`${c.sb} ${active ? on : ""}`} onClick={() => void attend(status)}
              >
                {t(`att${status}`)}{points !== undefined && <small>{signed(points, locale)}</small>}
              </button>
            );
          })}
        </div>
        {s.attendanceStatus === "LATE" && !isPending && (
          <QuickPick label={t("lateBy")} testId="late-pick" value={s.lateMinutes ?? null} options={LATE_MINUTES.map((x) => ({ value: x, text: fill(t("minutes"), { n: n(x) }) }))}
            onPick={async (lateMinutes) => (await post(`/api/circles/${circleId}/mark-attendance`, { studentId: sid, status: "LATE", lateMinutes, date }, t("attSaved"))).ok} />
        )}
      </section>

      <section className={c.sec}>
        <h3><span>{t("secTarget")}</span>{hasTasks && <span>{t(here ? "targetHint" : "targetLocked")}</span>}</h3>
        {tasks}
      </section>

      {!behalf && <section className={c.sec}>
        <h3><span>{t("secPraise")}</span><span>{t("optional")}</span></h3>
        {rewards.length > 0 && <div className={c.praise}>{rewards.map(grantButton)}</div>}
        {earned.length > 0 && (
          <p data-testid="today-earned-detail" className={c.hint} style={{ margin: "8px 0 0" }}>
            {t("earnedToday")} {earned.map((i) => `${i.nameAr} ${i.value > 0 ? "+" : "−"}${n(Math.abs(i.value))}`).join(" · ")}
          </p>
        )}
        <div style={{ marginTop: 8 }}><NotesSection studentId={sid} currentUserId={currentUserId} /></div>
      </section>}

      {(deductions.length > 0 || canCorrectPosition || s.program === "MARAQI") && (
        <details className={c.fold} data-testid="student-more">
          <summary>{t("otherActions")}</summary>
          <div>
            {deductions.length > 0 && <div className={c.praise}>{deductions.map(grantButton)}</div>}
            {s.program === "MARAQI" && (
              <div className={c.praise}>
                <button type="button" className={c.btn} disabled={!here} title={t("deferHint")}
                  onClick={() => void post(`/api/students/${sid}/session`, { kind: "defer", date }, t("deferSaved"), sid)}>{t("defer")}</button>
                {!behalf && <Link className={c.btn} href={`/admin/students/${sid}/weakness`}>{t("weaknessStudent")}</Link>}
              </div>
            )}
            {canCorrectPosition && detail?.today.newHifz?.kind !== "HELD" && <CorrectPosition studentId={sid} post={post} />}
          </div>
        </details>
      )}

      <div className={c.foot}>
        <h3>{t("todayPoints")}: <b className={tone}>{signed(today, locale)}</b></h3>
        <div className={c.acts}>
          <button type="button" className={c.btn} disabled={!onPrev} onClick={onPrev}>{t("prev")}</button>
          <button type="button" className={c.btnPrimary} disabled={!onNext} onClick={onNext}>{t(onNext ? "next" : "lastStudent")}</button>
        </div>
      </div>
    </div>
  );
}
