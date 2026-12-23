"use client";

import { useLocale, useT } from "@/i18n/useT";
import { clock, fill, num, percent } from "@/lib/ui-format";
import { isHere, rowState, signed, tasksOf } from "./_lib";
import type { DayLock, PanelDetail, PostFn, Student, UploadInfo } from "./_types";
import c from "./unified.module.css";

const R = 30;
const LEN = 2 * Math.PI * R;

/** ملخّص الحلقة اليوم: النسبة، والعدّادات، وموعد الرفع، ورفع اليوم (= اعتماده وقفله). */
export function Summary({ students, details, date, lock, upload, circleId, post, behalf }: {
  students: Student[];
  details: ReadonlyMap<string, PanelDetail>;
  date: string;
  lock: DayLock | null;
  upload: UploadInfo | null;
  circleId: string;
  post: PostFn;
  /** يرصد بالإنابة: يرفع اليوم، ولا يطلب فتحه. */
  behalf?: boolean;
}) {
  const t = useT("unified");
  const tl = useT("attendanceLock");
  const ts = useT("substitutes");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);

  const total = students.length;
  const done = students.filter((s) => rowState(s, details.get(s.studentId), date) !== "left").length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const main = students.map((s) => tasksOf(s, details.get(s.studentId), date)[0]?.result ?? null);
  const failed = main.filter((r) => r === false).length;
  const points = students.reduce((a, s) => a + (s.todayPoints ?? 0), 0);
  const unmarked = students.filter((s) => !s.attendanceStatus).length;

  const approve = () => {
    if (window.confirm(tl("approveConfirm"))) void post(`/api/circles/${circleId}/attendance/approve`, { date }, tl("approved"));
  };
  const requestUnlock = () => {
    const reason = window.prompt(tl("unlockReasonPrompt"));
    if (reason?.trim()) void post(`/api/circles/${circleId}/attendance/unlock-request`, { date, reason }, tl("unlockRequested"));
  };

  return (
    <aside className={`${c.card} ${c.sum}`} data-testid="circle-summary">
      <h3>{t("sumTitle")}</h3>
      <div className={c.ring}>
        <svg viewBox="0 0 72 72" aria-hidden>
          <circle cx="36" cy="36" r={R} fill="none" stroke="var(--color-soft)" strokeWidth="8" />
          <circle cx="36" cy="36" r={R} fill="none" stroke="var(--color-success)" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={LEN} strokeDashoffset={LEN * (1 - pct / 100)} transform="rotate(-90 36 36)" visibility={pct ? undefined : "hidden"} />
        </svg>
        <div><b>{percent(pct, locale)}</b><div className={c.hint}>{fill(t("progress"), { n: n(done), t: n(total) })}</div></div>
      </div>
      <div className={c.kv}>
        <div><span>{t("sumPresent")}</span><b><bdi>{n(students.filter(isHere).length)}/{n(total)}</bdi></b></div>
        <div><span>{t("sumMastered")}</span><b>{n(main.filter((r) => r === true).length)}</b></div>
        <div><span>{t("sumNotMastered")}</span><b className={failed ? c.neg : ""}>{n(failed)}</b></div>
        <div><span>{t("sumPoints")}</span><b>{signed(points, locale)}</b></div>
      </div>
      {lock?.locked ? (
        <div className={`${c.due} ${lock.state === "APPROVED" ? c.sent : ""}`}>
          {lock.state === "APPROVED"
            ? upload?.uploadedAt ? fill(t("uploadedAt"), { time: clock(upload.uploadedAt, locale) }) : t("uploaded")
            : tl("stateAutoLocked")}
        </div>
      ) : (
        <div className={c.due}>
          {upload ? fill(t("uploadDue"), { time: clock(upload.deadline, locale) }) : t("uploadToday")}
          {unmarked > 0 && <div>{fill(t("unmarked"), { n: n(unmarked) })}</div>}
        </div>
      )}
      {lock && (
        <div className={c.send}>
          {lock.locked && behalf ? <span className={c.hint}>{ts("lockedForSub")}</span> : lock.locked
            ? <button type="button" className={c.btn} title={tl("lockedHint")} onClick={requestUnlock}>{tl("requestUnlock")}</button>
            : <button type="button" className={c.btnPrimary} onClick={approve}>{t("uploadBtn")}</button>}
        </div>
      )}
    </aside>
  );
}
