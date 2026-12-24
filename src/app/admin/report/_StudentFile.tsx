"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { JourneyDay, JourneyMonth, JourneyProfile, JourneySummary } from "@/server/student-journey";
import { KhatmDate } from "@/components/KhatmDate";
import { Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { apiFetch } from "@/lib/api-fetch";
import { formatAyah } from "@/lib/format";
import { surahName } from "@/lib/surah-names";
import { fill, fullDate, hijriDayMonth, hijriMonthYear, num, weekday } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";
import s from "./journey.module.css";

const PROGRAM: Record<string, string> = { MARAQI: "maraqi", QAIDAH_MADANIYYAH: "civilBase", MUDDAKIR: "grpMuddakir", WEEKLY: "weekly" };
const ATT_TONE: Record<string, string> = { PRESENT: s.good, LEFT_EARLY: s.good, LATE: s.mid, ABSENT_UNEXCUSED: s.bad, LEFT_NO_PERMISSION: s.bad };
const RANK_TONE = { EXCELLENT: s.good, PASS: s.good, FAIL: s.bad };
const GRADE_TONE = { EXCELLENT: s.good, GOOD: s.mid, WEAK: s.bad };
const SUMMARY: [keyof JourneySummary, string][] = [
  ["present", "sPresent"], ["late", "sLate"], ["absent", "sAbsent"], ["excused", "sExcused"], ["left", "sLeft"], ["unrecorded", "sUnrecorded"],
  ["mastered", "sMastered"], ["notMastered", "sNotMastered"], ["tarseekh", "sTarseekh"], ["murajaah", "sMurajaah"], ["points", "sPoints"],
];

/** يجلب المسار، ويُبقي البيانات السابقة ظاهرةً ريثما يصل الجديد. */
function useLoad<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    setState("loading");
    void (async () => {
      const res = await apiFetch(url).catch(() => null);
      const json = res?.ok ? ((await res.json().catch(() => null)) as T | null) : null;
      if (!live) return;
      if (json) setData(json);
      setState(json ? "ready" : "failed");
    })();
    return () => { live = false; };
  }, [url, turn]);
  return { data, state, retry: useCallback(() => setTurn((x) => x + 1), []) };
}

/** ملفّ الطالب تحت اسمه. يُحمَّل عند فتحه فقط. */
export function StudentFile({ id, canReveal }: { id: string; canReveal: boolean }) {
  const t = useT("journey"), tn = useT("nav"), tu = useT("unified"), th = useT("hasad");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { data: p, state, retry } = useLoad<JourneyProfile>(`/api/students/${id}/journey`);
  const [nationalId, setNationalId] = useState<string | null>(null);
  const [idError, setIdError] = useState<string | null>(null);

  const reveal = async () => {
    const res = await apiFetch(`/api/students/${id}/reveal-id`, { method: "POST" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { nationalId?: string; error?: string } | null | undefined;
    if (res?.ok && j?.nationalId) setNationalId(j.nationalId);
    else setIdError(j?.error ?? t("loadFailed"));
  };

  if (state === "failed") return <div className={s.file}><p className={m.error} style={{ margin: "12px 0 0" }}>{t("loadFailed")} <button type="button" className={m.btn} onClick={retry}>{t("retry")}</button></p></div>;
  if (!p) return <div className={s.file}><div style={{ marginTop: 12 }}><Skeleton height={200} /></div></div>;

  const missing = <span className={s.missing}>{t("missing")}</span>;
  const day = (iso: string) => { const d = fullDate(iso, locale); return `${d.hijri} — ${d.gregorian}`; };
  const fact = (label: string, value: ReactNode) => <div><dt>{label}</dt><dd>{value ?? missing}</dd></div>;

  return (
    <div className={s.file} data-testid="student-file">
      <dl className={s.facts}>
        {fact(t("joinedOn"), p.joinedOn && day(p.joinedOn))}
        {fact(t("circle"), p.circleName)}
        {fact(t("teacher"), p.teachers.length ? p.teachers.join(locale === "ar" ? "، " : ", ") : null)}
        {fact(t("program"), p.program && (tn(PROGRAM[p.program] as never) || p.program))}
        {p.program === "MARAQI" && fact(t("track"), p.trackName)}
        {fact(t("position"), p.position ? fill(t("at"), { surah: surahName(p.position.surah), ayah: n(p.position.ayah) }) : p.lesson)}
        {fact(t("khatm"), <KhatmDate khatm={p.khatm} />)}
        {canReveal && fact(t("nationalId"), nationalId ? <bdi>{nationalId}</bdi> : (
          <><span className={s.missing}>{idError ?? t("hidden")}</span> {!idError && <button type="button" className={m.btn} onClick={() => void reveal()}>{t("reveal")}</button>}</>
        ))}
      </dl>

      <Month id={id} />

      <section>
        <h2>{t("notes")}</h2>
        {p.notes.length === 0 ? <p className={s.muted} style={{ margin: 0 }}>{t("noNotes")}</p> : (
          <ul className={s.rows}>{p.notes.map((x) => (
            <li key={x.id}><b>{tu(`note${x.category}`)}</b>: {x.body}<div className={s.muted}>{x.author} · {day(x.on)}</div></li>
          ))}</ul>
        )}
      </section>

      <section>
        <h2>{t("pointsBadges")}</h2>
        <p style={{ margin: "0 0 8px" }}>{t("balance")}: <b><bdi>{n(p.points)}</bdi></b></p>
        {p.badges.length === 0 ? <p className={s.muted} style={{ margin: 0 }}>{t("noBadges")}</p> : (
          <ul className={s.rows}>{p.badges.map((b) => <li key={b.id}>{b.emoji} <b>{b.nameAr}</b><div className={s.muted}>{day(b.on)}</div></li>)}</ul>
        )}
      </section>

      <section>
        <h2>{t("hasad")}</h2>
        {p.hasad.length === 0 ? <p className={s.muted} style={{ margin: 0 }}>{t("noHasad")}</p> : (
          <ul className={s.rows}>{p.hasad.map((h) => (
            <li key={h.id}>
              <b>{h.label}</b>: {h.result ? <span className={RANK_TONE[h.result]}>{th(`g${h.result}`)}</span> : missing}
              {h.errors !== null && <> · {fill(t("errors"), { n: n(h.errors) })}</>}
              {h.decision && <> · {th(`d${h.decision}`)}</>}
              <div className={s.muted}>{day(h.on)}</div>
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}

/** جدول الشهر الهجريّ وملخّصه. */
function Month({ id }: { id: string }) {
  const t = useT("journey"), tu = useT("unified");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [at, setAt] = useState("");
  const { data, state, retry } = useLoad<JourneyMonth>(`/api/students/${id}/journey?month=${at}`);

  if (state === "failed") return <p className={m.error} style={{ margin: 0 }}>{t("loadFailed")} <button type="button" className={m.btn} onClick={retry}>{t("retry")}</button></p>;
  if (!data) return <Skeleton height={200} />;

  const missing = <span className={s.missing}>{t("missing")}</span>;
  const lesson = (d: JourneyDay): ReactNode => {
    if (!d.lesson) return d.deferred ? <span className={s.mid}>{t("deferred")}</span> : missing;
    const { mastered, range, attempts, name } = d.lesson;
    const text = range ? formatAyah(...range) : name;
    return (
      <>
        {mastered === null ? missing : <span className={mastered ? s.good : s.bad}>{t(mastered ? "mastered" : "notMastered")}</span>}
        {text && <div className={s.muted}>{locale === "ar" ? text : text.replace(/[٠-٩]/g, (x) => String(x.charCodeAt(0) - 0x660))}</div>}
        {attempts !== null && <div className={s.muted}>{fill(t("attempts"), { n: n(attempts) })}</div>}
      </>
    );
  };
  const grade = (g: JourneyDay["tarseekhGrade"]) => g && <div className={GRADE_TONE[g]}>{tu(`grade${g}`)}</div>;
  const yes = (ok: boolean, text: string) => <span className={ok ? s.good : s.bad}>{text}</span>;

  return (
    <section data-testid="student-month" aria-busy={state === "loading"} style={{ opacity: state === "loading" ? 0.6 : 1 }}>
      <div className={s.month}>
        <button type="button" className={m.btn} aria-label={t("prevMonth")} disabled={state === "loading"} onClick={() => setAt(data.prev)}>{locale === "ar" ? "→" : "←"}</button>
        <h2 aria-live="polite">{hijriMonthYear(data.first, locale)}</h2>
        <button type="button" className={m.btn} aria-label={t("nextMonth")} disabled={!data.next || state === "loading"} onClick={() => setAt(data.next!)}>{locale === "ar" ? "←" : "→"}</button>
      </div>
      <div className={s.sum} data-testid="month-summary">
        {SUMMARY.map(([key, label]) => <div key={key}><span>{t(label as never)}</span><b><bdi>{n(data.summary[key])}</bdi></b></div>)}
      </div>
      {data.days.length === 0 ? <p className={s.muted}>{t("noDays")}</p> : (
        <table className={s.days}>
          <thead><tr>{(["day", "attendance", "lesson", "tarseekh", "murajaah"] as const).map((k) => <th key={k} scope="col">{t(k)}</th>)}</tr></thead>
          <tbody>
            {data.days.map((d) => (
              <tr key={d.date} data-testid="journey-day">
                <td>{weekday(d.date, locale)} {hijriDayMonth(d.date, locale)}{d.holiday && <div className={s.muted}>{d.holiday}</div>}{d.errors > 0 && <div className={s.muted}>{fill(t("recallErrors"), { n: n(d.errors) })}</div>}</td>
                <td data-label={t("attendance")}>
                  {d.attendance ? <span className={ATT_TONE[d.attendance]}>{d.attendance === "LATE" && d.lateMinutes !== null ? fill(tu("lateFor"), { n: n(d.lateMinutes) }) : tu(`att${d.attendance}`)}</span> : missing}
                  {d.note && <div className={s.muted}>{d.note}</div>}
                </td>
                <td data-label={t("lesson")}>{lesson(d)}</td>
                <td data-label={t("tarseekh")}>{d.tarseekh === null ? missing : yes(d.tarseekh, t(d.tarseekh ? "done" : "notDone"))}{grade(d.tarseekhGrade)}</td>
                <td data-label={t("murajaah")}>
                  {!d.murajaah ? missing : yes(d.murajaah.done, !d.murajaah.done ? t("notDone") : d.murajaah.count === null ? t("done") : fill(t("doneCount"), { n: n(d.murajaah.count) }))}
                  {grade(d.murajaahGrade)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
