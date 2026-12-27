"use client";

import { MAX_ATTEMPTS } from "@/lib/hasad-rating";
import { useDataText } from "@/i18n/useDataText";
import { useState, type ReactNode } from "react";
import type { JourneyProfile } from "@/server/student-journey";
import { BadgeIcon } from "@/components/BadgeIcon";
import { KhatmCard } from "@/components/Khatm";
import { ReportLogos } from "@/components/ReportLogos";
import { StudentRecord } from "@/components/StudentRecord";
import { useLoad } from "@/lib/useLoad";
import { Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { apiFetch } from "@/lib/api-fetch";
import { useFormat } from "@/i18n/useFormat";
import { fill, fullDate, num } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";
import s from "./journey.module.css";

const PROGRAM: Record<string, string> = { MARAQI: "maraqi", QAIDAH_MADANIYYAH: "civilBase", MUDDAKIR: "grpMuddakir", WEEKLY: "weekly" };
const RANK_TONE = { EXCELLENT: s.good, PASS: s.good, FAIL: s.bad };

/** ملفّ الطالب تحت اسمه. يُحمَّل عند فتحه فقط. */
export function StudentFile({ id, canReveal }: { id: string; canReveal: boolean }) {
  const td = useDataText();
  const { comma } = useFormat();
  const { surahName } = useFormat();
  const t = useT("journey"), tn = useT("nav"), tu = useT("unified"), tf = useT("followUp"), ta = useT("adminHome"), th = useT("hasad");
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
      <div style={{ marginTop: 12 }}><ReportLogos /><KhatmCard khatm={p.khatm} /></div>
      <dl className={s.facts}>
        {fact(t("joinedOn"), p.joinedOn && day(p.joinedOn))}
        {fact(t("circle"), p.circleName)}
        {fact(t("teacher"), p.teachers.length ? p.teachers.join(locale === "ar" ? comma : ", ") : null)}
        {fact(t("program"), p.program && (tn(PROGRAM[p.program] as never) || p.program))}
        {p.program === "MARAQI" && fact(t("track"), td(p.trackName))}
        {fact(t("position"), p.position ? fill(t("at"), { surah: surahName(p.position.surah), ayah: n(p.position.ayah) }) : p.lesson)}
        {canReveal && fact(t("nationalId"), nationalId ? <bdi>{nationalId}</bdi> : (
          <><span className={s.missing}>{idError ?? t("hidden")}</span> {!idError && <button type="button" className={m.btn} onClick={() => void reveal()}>{t("reveal")}</button>}</>
        ))}
      </dl>

      <StudentRecord src={`/api/students/${id}/journey`} staff />

      <section>
        <h2>{t("notes")}</h2>
        {p.notes.length === 0 ? <p className={s.muted} style={{ margin: 0 }}>{t("noNotes")}</p> : (
          <ul className={s.rows}>{p.notes.map((x) => (
            <li key={x.id}><b>{tu(`note${x.category}`)}</b>: {x.body}<div className={s.muted}>{x.author} · {day(x.on)}</div></li>
          ))}</ul>
        )}
      </section>

      <section data-testid="follow-ups">
        <h2>{tf("history")}</h2>
        {!p.followUps?.length ? <p className={s.muted} style={{ margin: 0 }}>{tf("none")}</p> : (
          <ul className={s.rows}>{p.followUps.map((x) => (
            <li key={x.id}><b>{x.reasons.map((r) => ta(`f${r}`)).join(" · ")}</b>{x.note && <div>{x.note}</div>}<div className={s.muted}>{fill(tf("by"), { name: x.by })} · {day(x.on)}</div></li>
          ))}</ul>
        )}
      </section>

      <section>
        <h2>{t("pointsBadges")}</h2>
        <p style={{ margin: "0 0 8px" }}>{t("balance")}: <b><bdi>{n(p.points)}</bdi></b></p>
        {p.badges.length === 0 ? <p className={s.muted} style={{ margin: 0 }}>{t("noBadges")}</p> : (
          <ul className={s.rows}>{p.badges.map((b) => <li key={b.id}><BadgeIcon badge={b} size={40} alt="" /> <b>{td(b.nameAr)}</b><div className={s.muted}>{day(b.on)}</div></li>)}</ul>
        )}
      </section>

      <section>
        <h2>{t("hasad")}</h2>
        {p.hasad.length === 0 ? <p className={s.muted} style={{ margin: 0 }}>{t("noHasad")}</p> : (
          <ul className={s.rows}>{p.hasad.map((h) => (
            <li key={h.id}>
              {h.kind && <>{th(`k${h.kind}`)} · </>}<b>{td(h.label)}</b>: {h.result ? <span className={RANK_TONE[h.result]}>{th(`g${h.result}`)}</span> : missing}
              {h.errors !== null && <> · {fill(t("errors"), { n: n(h.errors) })}</>}
              {h.kind && h.kind !== "DRAW" && <> · {fill(th("attemptOf"), { a: n(h.attemptNo), b: n(MAX_ATTEMPTS) })}</>}
              {h.decision && <> · {th(`d${h.decision}`)}</>}
              <div className={s.muted}>{day(h.on)}</div>
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
