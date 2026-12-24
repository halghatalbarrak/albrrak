"use client";

import { useEffect, useRef, useState } from "react";
import type { AdminHomeData } from "@/server/admin-home";
import type { UploadCell, UploadRow } from "@/server/upload-log";
import type { UploadStatus } from "@/lib/upload-status";
import { Button, Field, Input, Modal } from "@/components/ui";
import { clock, fill, hijriDayMonth, hijriMonthYear, num, percent, weekday } from "@/lib/ui-format";
import { hijriParts } from "@/lib/hijri-month";
import { useT, useLocale } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import s from "./home.module.css";

const MARK: Record<UploadStatus, string> = { ok: "✓", late: "", untimed: "✓", miss: "✕", off: "–", today: "·", none: "" };
const LABEL: Record<UploadStatus, string> = {
  ok: "upOk", late: "upLate", untimed: "upUntimed", miss: "upMiss", off: "upOff", today: "upToday", none: "upNone",
};
const LOW_PCT = 85; // §٢: الالتزام أحمرُ تحته

/** جدول رفع المعلّمين: صفٌّ لكلّ حلقة، وعمودٌ لكلّ يومٍ من الشهر الهجريّ الحاليّ.
 *  على الجوال يُفتح واليومُ ظاهرٌ كاملاً وقبله ما يتّسع من الأيّام الماضية، بلا يومٍ مقصوصٍ عند الأسماء. */
export function UploadTable({ data, canEdit, onChanged }: { data: AdminHomeData; canEdit: boolean; onChanged: () => void }) {
  const t = useT("adminHome");
  const locale = useLocale();
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const now = box?.querySelector<HTMLElement>("[data-anchor]");
    if (!box || !now) return;
    const [name, ...days] = [...now.parentElement!.children].map((el) => el.getBoundingClientRect());
    const today = now.getBoundingClientRect();
    const rtl = getComputedStyle(box).direction === "rtl";
    // أبعدُ يومٍ ماضٍ يتّسع المكان من أوّله إلى آخر اليوم الحاليّ؛ يُوضع عند حدّ عمود الأسماء.
    const room = box.clientWidth - name.width;
    const first = days.find((d) => (rtl ? d.right - today.left : today.right - d.left) <= room) ?? today;
    box.scrollLeft += rtl ? first.right - name.left : first.left - name.right;
  }, [data.today]);
  // اليوم، أو آخر يوم حلقةٍ قبله إن كان اليوم إجازة.
  const anchor = data.monthDays.filter((d) => d <= data.today).at(-1);
  const mark = (st: UploadStatus) => (st === "late" ? t("upLateMark") : MARK[st]);

  const describe = (row: UploadRow, c: UploadCell): string =>
    [
      `${weekday(c.date, locale)} ${hijriDayMonth(c.date, locale)}`,
      t(LABEL[c.status]),
      c.uploadedAt ? fill(t("upAt"), { time: clock(c.uploadedAt, locale) }) : null,
      c.onBehalf ? fill(t("upBySub"), { name: c.onBehalf }) : null,
      c.status === "today" ? fill(t("upDue"), { time: clock(row.todayDeadline, locale) }) : null,
    ].filter(Boolean).join(" · ");
  const showTip = (el: HTMLElement, text: string) => {
    const r = el.getBoundingClientRect();
    setTip({ text, x: Math.min(Math.max(r.left + r.width / 2, 130), window.innerWidth - 130), y: r.top - 6 });
  };

  return (
    <section className={`${s.card} ${s.full}`} id="uploads" data-testid="upload-table">
      <div className={s.head}>
        <h2>{fill(t("upTitle"), { month: hijriMonthYear(data.today, locale) })}</h2>
        {canEdit && <button type="button" className={s.more} onClick={() => setEditing(true)}>⚙ {t("upSettings")}</button>}
      </div>
      <div className={s.legend} style={{ marginBottom: 10 }}>
        {(["ok", "late", "miss", "today", "untimed"] as const).map((st) => (
          <span key={st}><b className={`${s.cell} ${s[`u_${st}`]}`} aria-hidden="true">{mark(st)}</b>{t(LABEL[st])}</span>
        ))}
        {data.uploads.some((u) => u.cells.some((x) => x.onBehalf)) && <span><b className={`${s.cell} ${s.u_ok} ${s.behalf}`} aria-hidden="true">✓</b>{t("upOnBehalf")}</span>}
      </div>

      {data.uploads.length === 0 ? <p className={s.empty}>{t("upEmpty")}</p> : (
        <div ref={scroller} className={`${s.scroll} ${s.upScroll}`} onScroll={() => setTip(null)}>
          <table className={s.up}>
            <thead>
              <tr>
                <th className={s.name} scope="col">{t("upColTeacher")}</th>
                {data.monthDays.map((d) => (
                  <th key={d} scope="col" aria-current={d === data.today ? "date" : undefined} data-anchor={d === anchor || undefined}>
                    {weekday(d, locale, "narrow")}<br />{num(hijriParts(d).day, locale)}
                  </th>
                ))}
                <th scope="col">{t("upColRate")}</th>
              </tr>
            </thead>
            <tbody>
              {data.uploads.map((row) => (
                <tr key={row.circleId}>
                  <th className={s.name} scope="row"><b>{row.teacherName}</b><span className={s.muted}>{row.circleName} · {t(`slot${row.timeSlot}`)}</span></th>
                  {row.cells.map((c) => {
                    const text = describe(row, c);
                    return (
                      <td key={c.date}>
                        <button type="button" className={`${s.cell} ${s[`u_${c.status}`]} ${c.onBehalf ? s.behalf : ""}`} aria-label={text} tabIndex={c.status === "none" ? -1 : 0}
                          onMouseEnter={(e) => showTip(e.currentTarget, text)} onMouseLeave={() => setTip(null)}
                          onFocus={(e) => showTip(e.currentTarget, text)} onBlur={() => setTip(null)}
                          onClick={() => setDetail(`${row.circleName}: ${text}`)}>{mark(c.status)}</button>
                      </td>
                    );
                  })}
                  <td className={s.sum}>
                    <b className={row.pct !== null && row.pct < LOW_PCT ? s.low : undefined}>{percent(row.pct, locale)}</b>
                    <div className={s.muted}>
                      {row.due === 0 ? t("upNoDue") : fill(t("upSummary"), { up: num(row.uploaded, locale), due: num(row.due, locale), miss: num(row.missed, locale), late: num(row.late, locale) })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={s.detail} aria-live="polite">{detail ?? <span className={s.muted}>{t("upHint")}</span>}</div>
      {tip && <div className={s.tip} role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
      {editing && <DeadlineDialog data={data} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged(); }} />}
    </section>
  );
}

const SLOTS = ["ASR", "MAGHRIB", "ISHA"] as const;

function DeadlineDialog({ data, onClose, onSaved }: { data: AdminHomeData; onClose: () => void; onSaved: () => void }) {
  const t = useT("adminHome");
  const [ends, setEnds] = useState(data.deadline.slotEnds);
  const [delay, setDelay] = useState(String(data.deadline.delayMinutes));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    setBusy(true); setFailed(false);
    const res = await apiFetch("/api/admin/upload-deadline", { method: "PUT", body: { slotEnds: ends, delayMinutes: Number(delay) } });
    setBusy(false);
    if (res.ok) onSaved(); else setFailed(true);
  }

  return (
    <Modal open onClose={onClose} title={t("dlTitle")} footer={
      <>
        <Button size="sm" disabled={busy || delay === ""} onClick={() => void save()}>{t("dlSave")}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>{t("dlCancel")}</Button>
      </>
    }>
      <p className={s.muted} style={{ marginTop: 0 }}>{t("dlHelp")}</p>
      {SLOTS.map((slot) => (
        <Field key={slot} label={fill(t("dlEnd"), { slot: t(`slot${slot}`) })}>
          <Input type="time" value={ends[slot]} onChange={(e) => setEnds({ ...ends, [slot]: e.target.value })} />
        </Field>
      ))}
      <Field label={t("dlDelay")}>
        <Input type="number" min={0} max={1440} value={delay} onChange={(e) => setDelay(e.target.value)} />
      </Field>
      {failed && <p role="alert" style={{ color: "var(--color-danger)", margin: 0 }}>{t("dlFailed")}</p>}
    </Modal>
  );
}
