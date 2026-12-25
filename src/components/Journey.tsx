"use client";
/* eslint-disable @next/next/no-img-element -- صورٌ زخرفيّة صغيرة ثابتة بأبعادها. */

import Link from "next/link";
import { useState } from "react";
import { useBrandSrc } from "@/components/BrandAssets";
import { KhatmCard } from "@/components/Khatm";
import { Modal } from "@/components/ui";
import { useDataText } from "@/i18n/useDataText";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { badgeAsset, type BrandAssetKey } from "@/lib/brand-assets";
import { fill, num } from "@/lib/ui-format";
import type { JourneyView } from "@/server/gamification/journey";
import type { JourneyTask, MapStation, ProgramMap } from "@/server/gamification/map";
import s from "./journey.module.css";


/** مواضع المحطّات على طريق الصورة، من أسفلها إلى أعلاها (٪). */
const STOPS = ([[298, 1037], [378, 1003], [436, 958], [383, 920], [235, 893], [186, 855], [298, 792], [380, 775], [433, 724], [392, 675], [315, 660], [232, 642], [180, 605], [210, 555], [290, 532], [369, 518], [418, 472], [300, 405], [218, 392], [158, 354], [360, 277], [415, 237], [368, 197], [305, 170]] as const)
  .map(([x, y]) => ({ x: (x / 612) * 100, y: (y / 1088) * 100 }));
const GATE = { x: 49, y: 7.5 };
const CHEST_EVERY = 5;

/** موضع المحطّة `i` من `count`: تتوزّع على الطريق كلّه، وآخرها عند البوّابة. */
const stopOf = (i: number, count: number) => STOPS[count < 2 ? 0 : Math.round((i * (STOPS.length - 1)) / (count - 1))]!;
/** الصندوق بجانب محطّته، في أبعد جهةٍ عن بقيّة المحطّات فلا تغطّيه واحدة. الصورة ٩:١٦، فالرأسيّ أطول. */
function chestSpot(i: number, count: number) {
  const at = stopOf(i, count), others = [GATE, ...Array.from({ length: count }, (_, k) => stopOf(k, count))];
  const room = (p: { x: number; y: number }) => Math.min(...others.map((o) => Math.hypot(o.x - p.x, ((o.y - p.y) * 16) / 9)));
  return [[13, -1], [-13, -1], [11, 5], [-11, 5], [11, -6], [-11, -6]]
    .map(([dx, dy]) => ({ x: at.x + dx!, y: at.y + dy! })).filter((p) => p.x > 7 && p.x < 93).reduce((a, b) => (room(b) > room(a) + 1 ? b : a));
}
const badgeKey = (kind: string): BrandAssetKey => badgeAsset(kind) ?? "badge.noMistake";
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const chestAt = (stations: MapStation[]) => stations.filter((x) => x.n % CHEST_EVERY === 0 || x.n === stations.length);

type Opened = { station: MapStation } | { chest: MapStation } | { badge: { nameAr: string; descAr: string; kind: string; earned: boolean } } | null;

/** شاشة الرحلة المعتمدة. يراها الطالب، ووليّه، ومعلّمه، والإدارة بالشكل نفسه. عرضٌ فقط. */
export function Journey({ data, studentId, reports }: { data: JourneyView; studentId: string; /** «التقارير» لمن له صفحتها. */ reports?: string }) {
  const t = useT("gamification");
  const tm = useT("maraqi");
  const td = useDataText();
  const locale = useLocale();
  const { counted } = useFormat();
  const src = useBrandSrc();
  const [shown, setShown] = useState(0);
  const [opened, setOpened] = useState<Opened>(null);
  const n = (v: number) => num(v, locale);
  const map = data.maps[Math.min(shown, data.maps.length - 1)];
  const earned = data.badges.earned.map((b) => ({ ...b, earned: true })), upcoming = data.badges.upcoming.map((b) => ({ ...b, earned: false }));
  const fresh = earned.filter((b) => data.justAwarded.includes(b.code));
  const chips = [
    { art: "badge.streak" as const, text: `🔥 ${counted(data.streak.current, "day")}`, show: data.streak.current > 0, id: "streak" },
    { art: "badge.treasure" as const, text: fill(t("pointsChip"), { n: n(data.points.balance) }), show: data.points.balance > 0, id: "points" },
    { art: "badge.stage" as const, text: counted(earned.length, "badge"), show: earned.length > 0, id: "badges" },
  ].filter((x) => x.show);

  return (
    <div className={s.page} data-testid="journey">
      <div className={s.top}>
        <KhatmCard studentId={studentId} />
        {reports && <Link className={s.reports} href={reports}>{t("reports")}</Link>}
      </div>
      <div className={s.grid}>
        <div>
          {chips.length > 0 && <div className={s.hud}>{chips.map((c) => <span key={c.id} className={s.chip} data-testid={`hud-${c.id}`}><img src={src(c.art)} alt="" />{c.text}</span>)}</div>}
          <div className={s.programs}>
            {data.maps.map((m, i) => {
              const text = `${t(`program${m.programKey}`)}${m.stage ? ` — ${td(m.stage)}` : ""}`;
              return data.maps.length > 1
                ? <button key={m.programKey} type="button" aria-pressed={i === shown} onClick={() => setShown(i)}>{text}</button>
                : <span key={m.programKey} data-on>{text}</span>;
            })}
            {data.finished.map((k) => <span key={k}>{t(`program${k}`)} ✓</span>)}
          </div>
          {map && <PathMap key={map.programKey} map={map} open={setOpened} />}
        </div>
        <div className={s.side}>
          {fresh.length > 0 && <section className={`${s.card} ${s.fresh}`}><h3>{t("badgeJustAwarded")}</h3>{fresh.map((b) => td(b.nameAr)).join(" · ")}</section>}
          {data.next && (
            <section className={s.card} data-testid="journey-next">
              <h3>{t("nextBadge")}</h3>
              <div className={s.next}>
                <img src={src(badgeKey(data.next.kind))} alt="" />
                <div>
                  <b>{td(data.next.nameAr)}</b>
                  <small>{td(data.next.descAr)}</small>
                  {data.next.progress && data.next.progress.done > 0 && (
                    <>
                      <span className={s.bar} aria-hidden><i style={{ width: `${(data.next.progress.done / data.next.progress.total) * 100}%` }} /></span>
                      <small>{fill(t("ofTotal"), { done: n(data.next.progress.done), total: counted(data.next.progress.total, "day") })}</small>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}
          <section className={s.card} data-testid="journey-today">
            <h3>{t("todayTasks")}</h3>
            {data.today.hold && <p data-testid="hasad-hold" className={s.hold}>{tm(data.today.hold.awaitingApproval ? "heldAwaiting" : "heldForHasad")}</p>}
            {data.today.tasks.length === 0 ? <small>{t("noTasks")}</small> : <div className={s.tasks}>{data.today.tasks.map((x) => <Task key={x.kind} task={x} />)}</div>}
            {data.today.points.length > 0 && <div className={s.earn}>{data.today.points.map((p) => <span key={p.nameAr}>{td(p.nameAr)} <b dir="ltr">+{n(p.value)}</b></span>)}</div>}
          </section>
          {earned.length + upcoming.length > 0 && (
            <section className={s.card} data-testid="journey-badges">
              <h3>{t("myBadges")}</h3>
              <div className={s.badges}>
                {[...earned, ...upcoming].map((b) => (
                  <button key={b.code} type="button" data-earned={b.earned} onClick={() => setOpened({ badge: b })}><img src={src(badgeKey(b.kind))} alt="" /><b>{td(b.nameAr)}</b></button>
                ))}
              </div>
            </section>
          )}
          <Cheer data={data} map={map} />
        </div>
      </div>
      <Details opened={opened} total={map?.stations.length ?? 0} close={() => setOpened(null)} />
    </div>
  );
}

function PathMap({ map, open }: { map: ProgramMap; open: (x: Opened) => void }) {
  const src = useBrandSrc();
  const t = useT("gamification");
  const locale = useLocale();
  const n = (v: number) => num(v, locale);
  const size = STOPS.length;
  const pages = Math.max(1, Math.ceil(map.stations.length / size));
  const at = map.stations.findIndex((x) => x.state === "CURRENT");
  const [page, setPage] = useState(at < 0 ? pages - 1 : Math.floor(at / size));
  const rows = map.stations.slice(page * size, (page + 1) * size);
  const chests = new Set(chestAt(map.stations).map((x) => x.n));
  const whole = map.stations.length > 0 && map.stations.every((x) => x.state === "DONE");
  return (
    <>
      <div className={s.map} data-testid="journey-map">
        <img className={s.back} src={src("journey.map")} alt="" />
        {page === pages - 1 && <span className={s.gate}>🏁 {t("stageEnd")}{whole ? " ✓" : ""}</span>}
        {rows.map((x, i) => {
          const { x: left, y: top } = stopOf(i, rows.length);
          const chest = chestSpot(i, rows.length);
          const pos = { left: `${left}%`, top: `${top}%` };
          return (
            <div key={x.n}>
              <button type="button" className={`${s.stop} ${s[x.state]}`} style={pos} data-testid="station" data-state={x.state} aria-label={`${fill(t("stationN"), { n: n(x.n) })} · ${t(`station_${x.state}`)}`} onClick={() => open({ station: x })}>
                {x.state === "LOCKED" ? "🔒" : n(x.n)}
              </button>
              {x.stars && <span className={s.stars} style={{ left: pos.left, top: `${top + 2.6}%` }} aria-hidden><StarRow n={x.stars} /></span>}
              {x.state === "CURRENT" && <img className={s.pin} src={src("journey.pin")} alt="" style={pos} />}
              {chests.has(x.n) && (
                <button type="button" className={s.chest} data-testid="chest" data-open={x.state === "DONE"} style={{ left: `${chest.x}%`, top: `${chest.y}%` }} aria-label={fill(t("chestN"), { n: n(x.n) })} onClick={() => open({ chest: x })}>
                  <img src={src("badge.treasure")} alt="" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {pages > 1 && (
        <div className={s.pages}>
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>{t("mapBefore")}</button>
          <span>{fill(t("mapPart"), { n: n(page + 1), total: n(pages) })}</span>
          <button type="button" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>{t("mapAfter")}</button>
        </div>
      )}
    </>
  );
}

const StarRow = ({ n }: { n: number }) => <>{[1, 2, 3].map((k) => <i key={k} data-off={k > n || undefined}>★</i>)}</>;

function usePart() {
  const t = useT("gamification");
  const td = useDataText();
  const locale = useLocale();
  const { formatAyah, counted } = useFormat();
  /** حدود المحطّة أو المهمّة كما هي. */
  return (x: Pick<MapStation, "range" | "pages" | "label"> & { units?: number | null }): string | null => {
    if (x.range) return formatAyah(x.range.fromSurah, x.range.fromAyah, x.range.toSurah, x.range.toAyah);
    if (x.pages) return fill(t(x.pages[0] === x.pages[1] ? "facesOne" : "facesRange"), { a: num(x.pages[0], locale), b: num(x.pages[1], locale) });
    return x.label ? td(x.label) : x.units ? counted(x.units, "unit") : null;
  };
}

function Task({ task }: { task: JourneyTask }) {
  const t = useT("gamification");
  const part = usePart()(task);
  return <div data-done={task.done} data-testid={`task-${task.kind}`}><b>{task.done ? "✓" : "…"} {t(`${task.done ? "did" : "do"}${task.kind}`)}</b>{part}</div>;
}

function Cheer({ data, map }: { data: JourneyView; map: ProgramMap | undefined }) {
  const t = useT("gamification");
  const locale = useLocale();
  const { counted } = useFormat();
  const at = map?.stations.find((x) => x.state === "CURRENT");
  const chest = map && at ? chestAt(map.stations).find((x) => x.n >= at.n) : undefined;
  const line = !data.started ? t("welcomeText") : chest && at ? fill(t("toChest"), { left: counted(chest.n - at.n + 1, "station"), n: num(at.n, locale) }) : null;
  return (
    <section className={s.cheer} data-testid="journey-cheer">
      <b>{fill(t(data.started ? "wellDone" : "welcome"), { name: firstName(data.name) })} 🌱</b>
      {line && <p>{line}</p>}
      {data.started && data.motivations[0] && <p>{data.motivations[0].text}</p>}
    </section>
  );
}

function Details({ opened, total, close }: { opened: Opened; total: number; close: () => void }) {
  const t = useT("gamification");
  const td = useDataText();
  const locale = useLocale();
  const part = usePart(), src = useBrandSrc();
  if (!opened) return null;
  const n = (v: number) => num(v, locale);
  let title: string, art: BrandAssetKey, dim = false, stars: number | null = null;
  const lines: (string | null)[] = [];
  if ("badge" in opened) {
    title = td(opened.badge.nameAr); art = badgeKey(opened.badge.kind); dim = !opened.badge.earned;
    lines.push(td(opened.badge.descAr), t(opened.badge.earned ? "badgeGot" : "badgeNotYet"));
  } else if ("chest" in opened) {
    const x = opened.chest;
    title = x.n === total ? t("chestLast") : fill(t("chestN"), { n: n(x.n) }); art = "badge.treasure"; dim = x.state !== "DONE";
    lines.push(fill(t(x.state === "DONE" ? "chestOpen" : "chestLocked"), { n: n(x.n) }));
  } else {
    const x = opened.station;
    title = fill(t("stationN"), { n: n(x.n) }); art = x.state === "DONE" ? "badge.stage" : "badge.firstDay"; dim = x.state === "LOCKED"; stars = x.stars;
    lines.push(part(x));
    if (x.state === "LOCKED") lines.push(fill(t("lockedUntil"), { n: n(x.n - 1) }));
    else if (x.state === "CURRENT") lines.push(t("youAreHere"), x.progress ? fill(t("ofTotal"), { done: n(x.progress.done), total: n(x.progress.total) }) : null);
    else lines.push(t(x.stars ? `stars${x.stars}` : "starsNone"));
  }
  return (
    <Modal open onClose={close} title={title}>
      <div className={s.details} data-testid="journey-details">
        <img src={src(art)} alt="" data-dim={dim || undefined} />
        {stars && <span className={s.big} aria-hidden><StarRow n={stars} /></span>}
        {lines.map((l, i) => l && <p key={i}>{l}</p>)}
      </div>
    </Modal>
  );
}
