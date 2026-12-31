"use client";

import Link from "next/link";
import { useState } from "react";

import type { AbsencePage } from "@/server/quran-day-absence";
import { DateInput } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { bothCalendars, fill, num } from "@/lib/ui-format";

interface Props {
  meeting: NonNullable<AbsencePage["meeting"]>; admin: boolean; busy: boolean;
  send: (body: { action: string; id?: string; [x: string]: unknown }) => Promise<void>;
  onExclude: (x: { id: string; studentId: string; name: string }) => void;
}

/** الغياب عن اللقاء الأسبوعيّ في الفصل: من أُوقف، ومن وقّع، ومن استحقّ الاستبعاد. القرار لإدارة المنصّة. */
export function MeetingAbsences({ meeting, admin, busy, send, onExclude }: Props) {
  const t = useT("pledge");
  const locale = useLocale();
  const { comma } = useFormat();
  const [term, setTerm] = useState(meeting.term);
  return (
    <>
      <h2>{fill(t("meetingTitle"), { n: num(meeting.rows.length, locale) })}</h2>
      <p className={c.sub}>{t("meetingRule")}</p>
      <form className={c.card} onSubmit={(e) => { e.preventDefault(); void send({ action: "term", date: term }); }}>
        <label className={c.field}>{t("term")}<DateInput required min={meeting.start} value={term} onChange={(e) => setTerm(e.target.value)} /></label>
        <p className={c.sub}>{t("termNote")}</p>
        <div className={c.acts}><button type="submit" className={c.btn} disabled={busy || !term || term === meeting.term}>{t("termSave")}</button></div>
      </form>
      {meeting.rows.length === 0 && <p className={c.sub}>{t("meetingNone")}</p>}
      {meeting.rows.map((x) => (
        <section key={x.studentId} className={c.card} data-testid="meeting-absence">
          <h3>{x.name}</h3>
          <div className={c.badges}>
            {x.due && <span className={`${c.badge} ${c.no}`}><b>{t("due")}</b></span>}
            {x.stop && <span className={`${c.badge} ${c.warn}`}>{t(x.stop.pledge ? "waitApprove" : "waitSign")}</span>}
          </div>
          {x.days.length > 0 && <p className={c.sub}>{fill(t("absences"), { list: x.days.map((d) => bothCalendars(d, locale)).join(comma) })}</p>}
          <div className={c.acts}>
            {admin && x.stop?.pledge && <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void send({ action: "approveMeeting", id: x.stop!.id })}>{t("approve")}</button>}
            {x.stop?.pledge && <Link className={c.btn} href={`/muddakir/pledge/${x.stop.pledge.id}`}>{t("view")}</Link>}
            {admin && x.due && <button type="button" className={c.btnDanger} disabled={busy} onClick={() => onExclude({ id: x.studentId, studentId: x.studentId, name: x.name })}>{t("exclude")}</button>}
          </div>
        </section>
      ))}
    </>
  );
}
