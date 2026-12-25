import type { ReactNode } from "react";

import { displayAr as t } from "@/i18n/ar/display"; // نصوص الشاشة عربيّةٌ دائماً: جمهورها أهل المسجد
import type { BadgeMark, CircleRow, RankItem, Slide } from "@/lib/display-payload";
import { BadgeIcon } from "@/components/BadgeIcon";
import { useBrandAsset } from "@/components/BrandAssets";
import { hhmmMakkah } from "@/lib/display-schedule";
import type { Frame } from "@/lib/display-seasons";
import { PAGE_SEC, racePage, rankingPage } from "@/lib/display-tv";
import { arNum } from "@/lib/format";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, hijriDayMonth, weekday } from "@/lib/ui-format";
import m from "./mosque.module.css";

// شاشات المسجد الأربع: ترويسةٌ واحدة (الشعار، والعنوان، والساعة) وتحتها المعروض. الألوان في mosque.module.css.

interface Props {
  cur: Slide | Frame | null; page: number; /** ما مضى من الصفحة، وnull للصورة المصغّرة: لا يتحرّك شريطها */ pageInMs: number | null;
  nameAr: string; nowMs: number; hijriAdjust: number;
}

export function MosqueSlide({ cur, page, pageInMs, nameAr, nowMs, hijriAdjust }: Props) {
  const day = makkahDayDate(new Date(nowMs)); // اسم اليوم من اليوم نفسه، والتاريخ بعد تعديل الرؤية
  const [title, body] = content(cur, page, pageInMs);
  return (
    <>
      <header className={m.head}>
        <img src="/png/logo.png" alt="" className={m.logo} />
        <h1 className={m.title} data-long={(title ?? nameAr).length > 26 || undefined}>{title ?? nameAr}</h1>
        <div className={m.when}>
          <span className={m.clock} dir="ltr">{hhmmMakkah(new Date(nowMs))}</span>
          <span>{weekday(day, "ar")} {hijriDayMonth(addDays(day, hijriAdjust), "ar")}</span>
        </div>
      </header>
      {body}
    </>
  );
}

/** عنوان الشريحة وجسمها. العنوان الغائب ⟵ اسم المسجد. */
function content(cur: Slide | Frame | null, page: number, inMs: number | null): [string | null, ReactNode] {
  switch (cur?.type) {
    case "program": return [cur.programNameAr, <Ranking key="b" ranking={cur.ranking} page={page} inMs={inMs} />];
    case "circles": return [cur.titleAr, <Race key="b" circles={cur.circles} page={page} inMs={inMs} />];
    case "images": return [null, <Photos key="b" urls={cur.urls} />];
    case "image": return [null, <Photos key="b" urls={[cur.imageUrl]} />];
    case "ad": return [null, cur.url ? <Photos key="b" urls={[cur.url]} /> : <AdText key="b" text={cur.text ?? ""} />];
    default: return [null, <div key="b" className={m.body}><img src="/png/logo.png" alt="" className={m.bigLogo} /></div>];
  }
}

const Badges = ({ of }: { of: BadgeMark[] }) => (of.length ? <span className={m.badges}>{of.slice(0, 5).map((b, i) => <BadgeIcon key={i} badge={b} size="calc(var(--u) * 3.6)" />)}</span> : null);

const Row = ({ r }: { r: RankItem }) => (
  <div className={m.row} data-testid="tv-row">
    <span className={m.no}>{arNum(r.rank)}</span>
    <span className={m.who}><b>{r.name}</b>{r.circle && <span className={m.circle}>{r.circle}</span>}</span>
    <Badges of={r.badges} />
    <b className={m.points}>{arNum(r.points)}</b>
  </div>
);

/** يميناً منصّة الأوائل ثابتة، ويساراً صفحةٌ من البقيّة. */
function Ranking({ ranking, page, inMs }: { ranking: RankItem[]; page: number; inMs: number | null }) {
  const { podium, rows, pages } = rankingPage(ranking, page);
  return (
    <div className={m.body}>
      <div className={m.podium} data-testid="tv-podium">
        {podium.map((r) => (
          <div key={r.rank} className={`${m.card} ${m[`p${r.rank}`]}`}>
            <span className={m.medal}>{arNum(r.rank)}</span>
            <b className={m.name}>{r.name}</b>
            {r.circle && <span className={m.circle}>{r.circle}</span>}
            <Badges of={r.badges} />
            <span className={m.score}><b>{arNum(r.points)}</b> {t.pointsWord}</span>
          </div>
        ))}
      </div>
      {rows.length > 0 && (
        <div className={m.side}>
          <div key={page} className={`${m.rows} ${pages > 1 ? m.paged : ""}`}>{rows.map((r) => <Row key={r.rank} r={r} />)}</div>
          <Pager page={page} pages={pages} inMs={inMs} />
        </div>
      )}
    </div>
  );
}

/** «صفحة 1 من 3»، وشريطٌ يمتلئ حتى تتبدّل الصفحة. */
function Pager({ page, pages, inMs }: { page: number; pages: number; inMs: number | null }) {
  if (pages < 2) return null;
  return (
    <div className={m.pager} data-testid="tv-pager">
      <span>{fill(t.pageOf, { p0: arNum(page + 1), p1: arNum(pages) })}</span>
      <span className={m.progress}><i key={page} style={inMs === null ? { animation: "none" } : { animationDuration: `${PAGE_SEC}s`, animationDelay: `-${inMs}ms` }} /></span>
    </div>
  );
}

/** منافسة الحلقات: شريطٌ لكلّ حلقةٍ بقدر متوسّط نقاط طالبها. */
function Race({ circles, page, inMs }: { circles: CircleRow[]; page: number; inMs: number | null }) {
  const { rows, pages } = racePage(circles, page);
  const max = Math.max(1, ...circles.map((r) => r.average));
  return (
    <div className={`${m.body} ${m.race}`}>
      <p className={m.note}>{t.averageNote}</p>
      <div key={page} className={`${m.rows} ${pages > 1 ? m.paged : ""}`}>
        {rows.map((r) => (
          <div key={r.rank} className={m.row}>
            <span className={m.no}>{arNum(r.rank)}</span>
            <b className={m.team}>{r.name}</b>
            <span className={m.bar}><i style={{ width: `${(r.average / max) * 100}%` }} /></span>
            <b className={m.points}>{arNum(r.average)}</b>
          </div>
        ))}
      </div>
      <Pager page={page} pages={pages} inMs={inMs} />
    </div>
  );
}

/** الصور كاملةً بلا قصّ. والصورة التي تعذّرت تُخفى فتبقى خلفيّة الليل. */
const Photos = ({ urls }: { urls: string[] }) => (
  <div className={`${m.body} ${m.photos}`}>
    {urls.map((url, i) => <div key={i} className={m.photo}><img src={url} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /></div>)}
  </div>
);

/** النصيحة المكتوبة، والفانوس فوقها. */
function AdText({ text }: { text: string }) {
  const lantern = useBrandAsset("display.lantern");
  return (
    <div className={m.body}>
      <div className={m.ad} data-size={text.length > 160 ? "s" : text.length > 70 ? "m" : "l"}>
        <img src={lantern.src} alt="" className={m.lantern} data-testid="tv-lantern" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        {text}
      </div>
    </div>
  );
}
