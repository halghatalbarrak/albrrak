"use client";

import Image from "next/image";
import { useState } from "react";
import type { JourneyMapView, JourneyStation } from "@/server/journey-map";
import { useBrandAsset } from "@/components/BrandAssets";
import { Modal, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { hasChest, JOURNEY_PATH, partOf, PART_SIZE } from "@/lib/journey-path";
import { fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import s from "./journey-map.module.css";

/** خرائط الطالب («me»: صاحب الحساب)، لكلّ برنامجٍ خريطة مرحلته. */
export function JourneyMap({ studentId }: { studentId: string }) {
  const t = useT("journeyMap");
  const { data, state, retry } = useLoad<{ maps: JourneyMapView[] }>(`/api/journey-map?student=${encodeURIComponent(studentId)}`);
  if (state === "failed") return <p role="alert" className={c.error}>{t("failed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>;
  if (!data) return <Skeleton height={320} />;
  if (!data.maps.length) return <p className={c.sub}>{t("empty")}</p>;
  return <>{data.maps.map((m) => <MapOf key={m.program} map={m} />)}</>;
}

/** الخريطة خلف زرّ، في ملفّ الطالب وعند وليّ الأمر: لا تُجلب ولا تطول الصفحة قبل فتحها. */
export function JourneyMapFold({ studentId }: { studentId: string }) {
  const t = useT("journeyMap");
  const [open, setOpen] = useState(false);
  return (
    <div className={s.fold}>
      <button type="button" className={c.btn} aria-expanded={open} data-testid="journey-fold" onClick={() => setOpen(!open)}>{t(open ? "hide" : "show")}</button>
      {open && <JourneyMap studentId={studentId} />}
    </div>
  );
}

type Opened = { kind: "station" | "chest"; at: number };

function MapOf({ map }: { map: JourneyMapView }) {
  const t = useT("journeyMap"), tg = useT("gamification");
  const td = useDataText(), locale = useLocale(), { formatAyah } = useFormat();
  const { stations } = map, total = stations.length;
  const parts = Math.ceil(total / PART_SIZE);
  const [part, setPart] = useState(() => partOf(stations.findIndex((x) => x.state === "CURRENT"), total));
  const [opened, setOpened] = useState<Opened | null>(null);
  const bg = useBrandAsset("journey.map"), pin = useBrandAsset("journey.pin"), chest = useBrandAsset("badge.treasure");

  const n = (x: number) => num(x, locale);
  const first = part * PART_SIZE;
  const stage = map.stageNo ? fill(tg("stSTAGE"), { n: n(map.stageNo) }) : map.stage ? td(map.stage) : null;
  const where = (x: JourneyStation): string | null =>
    [x.span ? formatAyah(x.span.from.surah, x.span.from.ayah, x.span.to.surah, x.span.to.ayah) : x.name ? td(x.name) : null,
      x.pages ? fill(t("pages"), { a: n(x.pages[0]), b: n(x.pages[1]) }) : null].filter(Boolean).join(" · ") || null;
  const name = (i: number) => fill(t("station"), { n: n(i + 1) });
  const starsText = (x: JourneyStation) => fill(t("stars"), { n: n(x.stars) });
  const label = (x: JourneyStation, i: number) => {
    const at = where(x);
    return [`${name(i)}${at ? `: ${at}` : ""}`, t(x.state), ...(x.state === "DONE" ? [starsText(x)] : [])].join(locale === "ar" ? "، " : ", ");
  };
  const cur = opened && stations[opened.at]!;

  return (
    <section className={s.wrap} data-testid="journey-map" data-program={map.program}>
      <h3 className={s.title}>{tg(`program${map.program}`)}{stage ? ` · ${stage}` : ""}</h3>
      {stations.every((x) => x.state === "DONE") && <p className={s.note}>{t("allDone")}</p>}
      {/* الطريق مرسومٌ على الصورة، فلا ينعكس مع اتّجاه اللغة. */}
      <div className={s.map} dir="ltr">
        <Image src={bg.src} fill sizes="(max-width:560px) 100vw, 520px" priority alt="" className={s.bg} />
        {part === parts - 1 && <span className={s.gate} dir="auto">🏁 {t("gate")}</span>}
        {stations.slice(first, first + PART_SIZE).map((x, k) => {
          const i = first + k, [left, top] = JOURNEY_PATH[k]!, now = x.state === "CURRENT", done = x.state === "DONE";
          return (
            <div key={i} className={s.spot}>
              <button type="button" className={`${s.station} ${s[x.state]}`} style={{ left: `${left}%`, top: `${top}%` }} aria-label={label(x, i)} aria-current={now ? "step" : undefined}
                data-testid="journey-station" data-state={x.state} onClick={() => setOpened({ kind: "station", at: i })}>
                {x.state === "LOCKED" ? "🔒" : n(i + 1)}
              </button>
              {done && x.stars > 0 && <span className={s.stars} style={{ left: `${left}%`, top: `${top + 2.6}%` }} aria-hidden>{"★".repeat(x.stars)}</span>}
              {now && <Image src={pin.src} width={pin.width} height={pin.height} sizes="73px" alt="" className={s.pin} style={{ left: `${left}%`, top: `${top - 2.6}%` }} data-testid="journey-pin" />}
              {hasChest(i, total) && (
                <button type="button" className={`${s.chest} ${done ? s.won : s.shut}`} style={{ left: `${left + (left < 50 ? 13 : -13)}%`, top: `${top - 1}%` }} data-testid="journey-chest" data-open={done || undefined}
                  aria-label={`${t("chest")}: ${t(done ? "open" : "shut")}`} onClick={() => setOpened({ kind: "chest", at: i })}>
                  <Image src={chest.src} width={chest.width} height={chest.height} sizes="64px" alt="" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {parts > 1 && (
        <nav className={s.parts} data-testid="journey-parts">
          <button type="button" className={c.btn} disabled={part === 0} onClick={() => setPart(part - 1)}>{t("prev")}</button>
          <span>{fill(t("part"), { n: n(part + 1), total: n(parts) })}</span>
          <button type="button" className={c.btn} disabled={part === parts - 1} onClick={() => setPart(part + 1)}>{t("next")}</button>
        </nav>
      )}
      <Modal open={!!opened} onClose={() => setOpened(null)} title={opened?.kind === "chest" ? t("chest") : opened ? name(opened.at) : ""}>
        {opened && cur && (
          <div className={s.info} data-testid="journey-info">
            {opened.kind === "chest" ? <p>{fill(t(cur.state === "DONE" ? "chestOpen" : "chestShut"), { n: n(opened.at + 1) })}</p> : (
              <>
                {where(cur) && <p><b>{where(cur)}</b></p>}
                <p>{t(cur.state)}</p>
                {cur.progress && <p>{fill(t("progress"), { done: n(cur.progress.done), total: n(cur.progress.total) })}</p>}
                {cur.state === "DONE"
                  ? cur.stars > 0 ? <><p>{starsText(cur)} <span aria-hidden className={s.gold}>{"★".repeat(cur.stars)}</span></p><p className={c.sub}>{t("starsWhy")}</p></> : <p className={c.sub}>{t("noStars")}</p>
                  : <p className={c.sub}>{t(cur.state === "CURRENT" ? "now" : "unlock")}</p>}
              </>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
