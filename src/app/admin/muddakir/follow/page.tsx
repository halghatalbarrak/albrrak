"use client";

import { useState } from "react";
import type { FollowHafiz, HafizFollow } from "@/server/hafiz-follow";
import { AppShell, Skeleton } from "@/components/ui";
import { Arrow } from "@/components/ui/Arrow";
import c from "@/components/ui/manage.module.css";
import { counted } from "@/i18n/plural";
import { spanText } from "@/i18n/span";
import { useLocale, useT } from "@/i18n/useT";
import { commitment, levelOf, PERIODS, standing, weekKinds, type Level, type Period } from "@/lib/hafiz-follow";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { fill, num, percent } from "@/lib/ui-format";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import { Journey } from "./_Journey";
import { dayKinds, Legend, LEVEL_CLASS, Periods, Squares } from "./_parts";
import s from "./follow.module.css";

const MAIN = ["regular", "wavering", "cut"] as const, REST = ["new", "excused"] as const;
const days = (n: number) => ({ years: 0, months: 0, days: n });

/** «متابعة الحفّاظ»: كلّ حافظٍ بأيّامه والتزامه، الأضعف أوّلاً، ومنها «مسيرة الحافظ». */
export default function HafizFollowPage() {
  const { me } = useMe();
  const t = useT("hafizFollow"), locale = useLocale();
  const { data, state, retry } = useLoad<HafizFollow>("/api/muddakir/follow");
  const { id: openId, open, close } = useOpenInUrl("hafiz");
  useListPlace(!!openId);
  const [period, setPeriod] = useState<Period>("month");
  const [level, setLevel] = useState<Level | null>(null);
  const [search, setSearch] = useState("");
  const n = (x: number) => num(x, locale);
  const { days: length } = PERIODS[period], weeks = period !== "month";

  const standingText = (h: FollowHafiz): string => {
    if (h.paused) return t("sPaused");
    const x = standing(h.marks);
    if (x.kind === "never") return t("sNever");
    if (x.kind === "last") return fill(t("sLast"), { when: x.days === 0 ? t("today") : x.days === 1 ? t("yesterday") : fill(t("before"), { days: spanText(days(x.days), locale, "OBL") }) });
    return fill(t(x.kind === "cut" ? "sCut" : "sStreak"), { days: spanText(days(x.days), locale, x.kind === "cut" ? "OBL" : "ACC") });
  };

  const body = (d: HafizFollow) => {
    const rows = d.hafiz.map((h) => { const marks = h.marks.slice(0, length); return { ...h, now: marks, level: levelOf(marks), pct: commitment(marks).pct ?? 0 }; });
    // من لا يُصنَّف لا يُحسب ضعيفاً: بعد المصنّفين.
    const rank = (r: (typeof rows)[number]) => (r.level === "new" || r.level === "excused" ? 1000 : r.pct);
    const of = (l: Level) => rows.filter((r) => r.level === l).length;
    const q = normalizeArabic(search);
    const shown = rows.filter((r) => (!level || r.level === level) && (!q || normalizeArabic(r.name).includes(q))).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "ar"));
    const pick = (l: Level) => setLevel(level === l ? null : l);
    return (
      <div className={s.page} hidden={!!openId} data-testid="follow">
        <header className={s.top}>
          <p className={s.sub}>{fill(t("summary"), { n: counted(rows.length, "hafiz", locale), days: spanText(days(length), locale, "ACC") })}</p>
          <Periods value={period} onChange={setPeriod} />
        </header>
        {rows.length === 0 ? <p className={c.empty}>{t("empty")}</p> : (
          <>
            <div className={s.tiles}>
              {MAIN.map((l) => <button key={l} type="button" className={s.tile} aria-pressed={level === l} onClick={() => pick(l)} data-testid={`level-${l}`}><b className={LEVEL_CLASS[l]}>{n(of(l))}</b>{t(`l${l}`)}</button>)}
            </div>
            {REST.some((l) => of(l)) && <div className={s.row}>{REST.filter((l) => of(l)).map((l) => <button key={l} type="button" className={s.few} aria-pressed={level === l} onClick={() => pick(l)}>{t(`l${l}`)} {n(of(l))}</button>)}</div>}
            <input type="search" className={s.search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
            <Legend weeks={weeks} />
            <p className={s.hint}>{t(weeks ? "orderWeek" : "orderDay")} {t("levels")}</p>
            {shown.length === 0 && <p className={c.empty}>{t("noMatch")}</p>}
            <ul className={s.list}>
              {shown.map((r) => (
                <li key={r.studentId} className={s.card} data-testid="follow-card">
                  <div className={s.cardHead}>
                    <h3>{r.name}</h3>
                    <b className={LEVEL_CLASS[r.level]}>{r.level === "new" || r.level === "excused" ? t(`l${r.level}`) : percent(r.pct, locale)}</b>
                  </div>
                  <Squares marks={r.now} kinds={weeks ? weekKinds(r.now) : dayKinds(r.now)} weeks={weeks} />
                  <div className={s.foot}>
                    <span>{standingText(r)}</span>
                    <button type="button" aria-label={fill(t("openOf"), { name: r.name })} onClick={() => open(r.studentId)}>{t("open")} <Arrow /></button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  };

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/follow" title={t("title")} crumbs={[{ label: t("crumb") }]}>
      {openId && <Journey key={openId} id={openId} period={period} setPeriod={setPeriod} onBack={close} />}
      {state === "failed" && !openId && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {data ? body(data) : state !== "failed" && !openId && <Skeleton height={420} />}
    </AppShell>
  );
}
