"use client";

import Link from "next/link";
import type { HafizRow } from "@/server/muddakir-enrollment";
import { KhatmLine } from "@/components/Khatm";
import c from "@/components/ui/manage.module.css";
import { useMuddakirText } from "@/i18n/useMuddakirText";
import { useLocale, useT } from "@/i18n/useT";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill, num, percent } from "@/lib/ui-format";
import { trackKey } from "@/lib/muddakir-track-key";
import s from "./huffaz.module.css";

const FACES = 604;
export type HafizAct = "position" | "supervisor" | "track" | "mode" | "tilawa" | "pause" | "return";

/** بطاقة الحافظ: مختصرةٌ، وتُفتح لختمته المتوقّعة وأزرار المدير. المشرف يراها بلا أزرار. */
export function HafizCard({ hafiz: h, open, onToggle, act, moves = false, busy, expels = false }: { hafiz: HafizRow; open: boolean; onToggle: () => void; act: ((what: HafizAct) => void) | null; /** الإداريّ: النقل وحده. */ moves?: boolean; busy: boolean; /** إدارة المنصّة وحدها تفصل. */ expels?: boolean }) {
  const t = useT("muddakir"), te = useT("expel"), tn = useT("muddakirNotices");
  const locale = useLocale();
  const { stageLabel } = useMuddakirText();
  const pct = Math.floor((h.memorized / FACES) * 100);
  const button = (what: HafizAct, label: string, on = false) => <button type="button" className={c.btn} disabled={busy} aria-pressed={what === "tilawa" ? on : undefined} onClick={() => act!(what)}>{label}</button>;
  return (
    <li className={s.card} data-testid="hafiz-card" data-paused={!!h.paused}>
      <button type="button" className={s.top} aria-expanded={open} onClick={onToggle}>
        <span className={s.row}><span className={s.name}>{h.name}</span><span className={s.arrow} aria-hidden /></span>
        <span className={c.badges}>
          {h.paused && <span className={`${c.badge} ${c.no}`}>{t("fPaused")}</span>}
          <span className={c.badge}>{stageLabel(h.stage)}</span>
          <span className={c.badge}>{t(h.deliveryMode === "REMOTE" ? "deliveryRemote" : "deliveryInPerson")}</span>
          <span className={c.badge}>{t(trackKey(h.track))}</span>
          {h.pendingTrack != null && <span className={`${c.badge} ${c.warn}`}>{fill(tn("next"), { track: t(trackKey(h.pendingTrack)) })}</span>}
          <span className={`${c.badge} ${h.supervisorId ? c.ok : c.warn}`}>{h.supervisorName ?? t("noSupervisor")}</span>
          {h.mode === "REVIEW_ONLY" && <span className={`${c.badge} ${c.warn}`}>{t("reviewOnlyBadge")}</span>}
        </span>
        <span className={s.bar} aria-hidden><i style={{ width: `${pct}%` }} /></span>
        <span className={s.pct}>{fill(t("hafizProgress"), { pct: percent(pct, locale), n: num(h.memorized, locale) })}</span>
      </button>
      {open && (
        <div className={s.open} data-testid="hafiz-open">
          {h.paused && <p className={c.note}>{fill(t("pausedSince"), { date: bothCalendars(makkahDayDate(new Date(h.paused.since)), locale) })}{h.paused.reason && <><br />{h.paused.reason}</>}</p>}
          <KhatmLine studentId={h.studentId} />
          {act && moves && <div className={s.acts}>{button("supervisor", t("supervisorSet"))}</div>}
          {act && !moves && (
            <div className={s.acts}>
              {button("position", t("positionEdit"))}
              {button("supervisor", t("supervisorSet"))}
              {button("track", tn("change"))}
              {button("mode", t(h.mode === "ACTIVE" ? "setReviewOnly" : "setActive"))}
              {button("tilawa", `${t("tilawaSwitchLabel")}: ${t(h.tilawaEnabled ? "tilawaOn" : "tilawaOff")}`, h.tilawaEnabled)}
              <Link className={c.btn} href={`/admin/muddakir/overview?hafiz=${h.studentId}`}>{t("hafizReportBtn")}</Link>
              {h.paused ? button("return", t("returnBtn")) : button("pause", t("pauseBtn"))}
              {expels && <Link className={`${c.link} ${s.expel}`} href={`/admin/muddakir/expel?hafiz=${h.studentId}`}>{te("link")}</Link>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
