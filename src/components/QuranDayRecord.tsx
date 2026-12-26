"use client";

import type { DayPresence, QuranDayRecord as Data } from "@/server/quran-day-record";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import s from "./quran-day-record.module.css";

const TONE: Record<DayPresence, string> = { ATTENDED: c.ok!, APOLOGISED: c.warn!, ABSENT: c.no! };
const STATE = { PENDING: "stPENDING", ACCEPTED: "stACCEPTED", REJECTED: "stREJECTED" } as const;
const DECISION = { RESTORED: "dRESTORED", EXPELLED: "dEXPELLED", ATTENDED: "dATTENDED" } as const;
const HIZB = { new: "sNew", active: "sActive", stopped: "sStopped", done: "sDone" } as const;

/** سجلّ أيّام الحافظ القرآنيّة بخلاصته. نصوص الأعذار لا تصل من الخادم إلّا لإدارة المنصّة. */
export function QuranDayRecord({ studentId }: { studentId: string }) {
  const t = useT("listeners"), td = useDataText();
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { data, state, retry } = useLoad<Data>(`/api/muddakir/quran-day/record?student=${encodeURIComponent(studentId)}`);
  const date = (iso: string) => bothCalendars(iso.length > 10 ? makkahDayDate(new Date(iso)) : iso, locale);
  const join = (...x: (string | null | false)[]) => x.filter(Boolean).join(" · ");
  if (state === "failed") return <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>;
  if (!data) return <p className={c.sub}>…</p>;
  const { attended, apologised, absent, suspended } = data.summary;
  return (
    <div className={s.record} data-testid="record">
      <p className={c.note}><b>{fill(t("summary"), { attended: n(attended), apologised: n(apologised), absent: n(absent), suspended: n(suspended) })}</b></p>
      {data.days.length === 0 && <p className={c.sub}>{t("recordNone")}</p>}
      {data.days.map((d) => (
        <section key={d.dayId} className={s.day}>
          <h3>{date(d.at)}</h3>
          <div className={c.badges}>
            <span className={`${c.badge} ${TONE[d.status]}`}>{t(`p${d.status}`)}</span>
            {d.makeup && <span className={c.badge}>{t("pMakeup")}</span>}
          </div>
          {d.hizbs.length > 0 && <ul>{d.hizbs.map((h) => <li key={h.hizb}>{join(fill(t("recHizb"), { n: n(h.hizb), e: n(h.errors), d: n(h.doubts) }), t(HIZB[h.status]), h.listeners.map(td).join(" · "))}</li>)}</ul>}
          {d.apologies.map((a) => <p key={a.id}>{join(fill(t("recApology"), { text: a.reason ?? t(STATE[a.status as keyof typeof STATE]) }), a.reason !== null && t(STATE[a.status as keyof typeof STATE]), a.by && fill(t("decidedBy"), { name: a.by }))}</p>)}
          {d.suspension && (
            <>
              <p>{d.suspension.excuse ? fill(t("recExcuse"), { text: d.suspension.excuse }) : t(d.suspension.hasExcuse ? "excuseWritten" : "excuseMissing")}</p>
              <p><b>{d.suspension.decision
                ? fill(t("recDecision"), { text: join(t(DECISION[d.suspension.decision as keyof typeof DECISION]), d.suspension.by && fill(t("decidedBy"), { name: d.suspension.by }), d.suspension.at && date(d.suspension.at), d.suspension.reason) })
                : t("recWaiting")}</b></p>
              {d.suspension.makeupDate && <p>{t("makeupDate")}: {date(d.suspension.makeupDate)}</p>}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
