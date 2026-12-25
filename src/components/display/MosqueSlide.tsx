import type { ReactNode } from "react";

import { displayAr as t } from "@/i18n/ar/display"; // نصوص الشاشة عربيّةٌ دائماً: جمهورها أهل المسجد
import type { CircleRow, RankItem, Slide } from "@/lib/display-payload";
import { hhmmMakkah } from "@/lib/display-schedule";
import type { Frame } from "@/lib/display-seasons";
import { partitionRanking } from "@/lib/display-tv";
import { arNum } from "@/lib/format";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { hijriDayMonth, weekday } from "@/lib/ui-format";
import m from "./mosque.module.css";

// شاشات المسجد الأربع: ترويسةٌ واحدة (الشعار، والعنوان، والساعة) وتحتها المعروض. الألوان في mosque.module.css.

interface Props { cur: Slide | Frame | null; nameAr: string; nowMs: number; hijriAdjust: number }

export function MosqueSlide({ cur, nameAr, nowMs, hijriAdjust }: Props) {
  const day = makkahDayDate(new Date(nowMs)); // اسم اليوم من اليوم نفسه، والتاريخ بعد تعديل الرؤية
  const [title, body] = content(cur);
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
function content(cur: Slide | Frame | null): [string | null, ReactNode] {
  switch (cur?.type) {
    case "program": return [cur.programNameAr, <Ranking key="b" ranking={cur.ranking} />];
    case "circles": return [cur.titleAr, <Race key="b" rows={cur.circles} />];
    case "images": return [null, <Photos key="b" urls={cur.urls} />];
    case "image": return [null, <Photos key="b" urls={[cur.imageUrl]} />];
    case "ad": return [null, cur.url ? <Photos key="b" urls={[cur.url]} /> : <AdText key="b" text={cur.text ?? ""} />];
    default: return [null, <div key="b" className={m.body}><img src="/png/logo.png" alt="" className={m.bigLogo} /></div>];
  }
}

const Badges = ({ of }: { of: string[] }) => (of.length ? <span className={m.badges}>{of.slice(0, 5).join(" ")}</span> : null);

const Row = ({ r }: { r: RankItem }) => (
  <div className={m.row} data-testid="tv-row">
    <span className={m.no}>{arNum(r.rank)}</span>
    <span className={m.who}><b>{r.name}</b>{r.circle && <span className={m.circle}>{r.circle}</span>}</span>
    <Badges of={r.badges} />
    <b className={m.points}>{arNum(r.points)}</b>
  </div>
);

/** الصفحة الأولى: يميناً منصّة الثلاثة الأوائل، ويساراً صفوف 4–10 تملأ الارتفاع. وما بعدها عمودان. */
function Ranking({ ranking }: { ranking: RankItem[] }) {
  if ((ranking[0]?.rank ?? 1) > 1) {
    const half = Math.max(5, Math.ceil(ranking.length / 2));
    return <div className={m.body}>{[ranking.slice(0, half), ranking.slice(half)].map((col, i) => col.length > 0 && <div key={i} className={`${m.rows} ${m.top}`}>{col.map((r) => <Row key={r.rank} r={r} />)}</div>)}</div>;
  }
  const { podium, rows } = partitionRanking(ranking);
  return (
    <div className={m.body}>
      <div className={m.podium}>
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
      {rows.length > 0 && <div className={m.rows}>{rows.map((r) => <Row key={r.rank} r={r} />)}</div>}
    </div>
  );
}

/** منافسة الحلقات: شريطٌ لكلّ حلقةٍ بقدر متوسّط نقاط طالبها. */
function Race({ rows }: { rows: CircleRow[] }) {
  const shown = rows.slice(0, 10);
  const max = Math.max(1, ...shown.map((r) => r.average));
  return (
    <div className={`${m.body} ${m.race}`}>
      <p className={m.note}>{t.averageNote}</p>
      <div className={m.rows}>
        {shown.map((r) => (
          <div key={r.rank} className={m.row}>
            <span className={m.no}>{arNum(r.rank)}</span>
            <b className={m.team}>{r.name}</b>
            <span className={m.bar}><i style={{ width: `${Math.max(0, (r.average / max) * 100)}%` }} /></span>
            <b className={m.points}>{arNum(r.average)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** الصور كاملةً بلا قصّ. والصورة التي تعذّرت تُخفى فتبقى خلفيّة الليل. */
const Photos = ({ urls }: { urls: string[] }) => (
  <div className={`${m.body} ${m.photos}`}>
    {urls.map((url, i) => <div key={i} className={m.photo}><img src={url} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /></div>)}
  </div>
);

const AdText = ({ text }: { text: string }) => (
  <div className={m.body}><div className={m.ad} data-size={text.length > 160 ? "s" : text.length > 70 ? "m" : "l"}>{text}</div></div>
);
