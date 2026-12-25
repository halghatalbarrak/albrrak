"use client";
/* eslint-disable @next/next/no-img-element -- وضع التلفاز: خلفيّاتٌ وصورٌ بأبعادٍ متغيّرة لا يناسبها next/image. */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { ui } from "@/components/ui/tokens";
import { displayAr as t } from "@/i18n/ar/display"; // نصوص الشاشة عربيّةٌ دائماً: جمهورها أهل المسجد
import { buildFrames, type Frame } from "@/lib/display-seasons";
import type { CircleRow, HomeTop, Payload, RankItem, Slide, Son } from "@/lib/display-payload";
import { partitionRanking, pickBackground } from "@/lib/display-tv";
import { hhmmMakkah, pickActiveWindow } from "@/lib/display-schedule";
import { arNum } from "@/lib/format";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { hijriDayMonth, weekday } from "@/lib/ui-format";
import s from "./tv.module.css";

// شاشة العرض (وضع التلفاز): تتابعُ شرائح، وتبديلٌ آليّ بين العروض وصور المسجد بحسب الوقت، وتحديثٌ وإعادة
// اتّصالٍ بإبقاء آخر بياناتٍ سليمة. يستعملها رابط الشاشة العامّ، واستعراض المدير (stage).

const FRAME = ["/brand/badge-frame-gold.webp", "/brand/badge-frame-silver.webp", "/brand/badge-frame-bronze.webp"];
const MIN_REFRESH = 60, MAX_BACKOFF = 300, MAX_WAIT_MS = 30_000, MIN_SLIDE_SEC = 5;
const u = (n: number): string => `calc(var(--u) * ${n})`;
const w = (n: number): string => `calc(var(--w) * ${n})`;

/** ما يُعرض في لحظة: مفتاحه وشرائحه وبدايته وحدُّه. */
function playlist(data: Payload, nowMs: number): { key: string; items: (Slide | Frame)[]; startMs: number; endMs: number } {
  if (data.kind === "HOME") return { key: "home", items: data.slides, startMs: 0, endMs: 0 };
  // انقطع الاتّصال حتى انتهى الجدول ⟵ آخر مقطعٍ معروف، فلا تظهر فارغة.
  const seg = pickActiveWindow(data.segments, nowMs) ?? data.segments[data.segments.length - 1]!;
  if (seg.show) return { key: seg.show, items: data.shows[seg.show] ?? [], startMs: seg.startMs, endMs: seg.endMs };
  const p = seg.plan!;
  return { key: JSON.stringify(p), items: buildFrames(p.images, p.ads, p.perView, p.durationSec), startMs: 0, endMs: seg.endMs };
}

/** الشريحة الجارية وما بقي لها، من الساعة وحدها: فكلّ من يفتح الشاشة (التلفاز والبثّ المباشر) يرى الشريحة نفسها. */
function slideAt(items: { durationSec: number }[], elapsedMs: number): { idx: number; leftMs: number } {
  const len = items.map((x) => Math.max(MIN_SLIDE_SEC, x.durationSec) * 1000), total = len.reduce((a, b) => a + b, 0);
  if (items.length < 2) return { idx: 0, leftMs: Infinity };
  let t = ((elapsedMs % total) + total) % total, idx = 0;
  while (t >= len[idx]!) t -= len[idx++]!;
  return { idx, leftMs: len[idx]! - t };
}

interface Props {
  /** أوّل شريحةٍ وحدها بلا تتابع (الصورة المصغّرة). */ still?: boolean;
 
  /** جلب البيانات. */ load: () => Promise<Response>;
  /** تحديثٌ مستمرّ (التلفاز)، أو مرّةٌ واحدة (الاستعراض). */ live?: boolean;
  /** مقاس المسرح في الاستعراض. */ stage?: { width: number; height: number };
}

export function DisplayTv({ load, live = true, still = false, stage }: Props) {
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const opened = useRef(0); /* الاستعراض يبدأ من أوّل شريحة {live=false} */
  const skew = useRef<number | null>(null); // ساعة التلفاز قد تكون خاطئة: نعتمد ساعة الخادم

  // ── التحديث الآليّ وإعادة الاتّصال (مؤقّتٌ واحدٌ يُنظَّف) ──
  useEffect(() => {
    let alive = true, wait = 0, build: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      let next: number;
      try {
        const res = await load();
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as Payload;
        if (!alive) return;
        if (build !== null && j.build !== build && !stage) { window.location.reload(); return; } // نُشر تحديثٌ للموقع
        build = j.build; wait = 0;
        // زمن الطلب يختلف قليلاً كلّ مرّة: لا تُضبط الساعة لأجله فتعود شريحةٌ مضت.
        const off = j.serverNowMs - Date.now();
        if (skew.current === null || Math.abs(off - skew.current) > 2000) skew.current = off;
        opened.current ||= Date.now() + skew.current;
        setData(j); setFailed(false); setNowMs(Date.now() + skew.current);
        next = Math.max(MIN_REFRESH, j.refreshSec);
      } catch {
        if (!alive) return;
        setFailed(true); // وتبقى آخر بياناتٍ سليمة معروضة
        next = wait = Math.min(MAX_BACKOFF, wait ? wait * 2 : MIN_REFRESH);
      }
      if (live) timer = setTimeout(() => void run(), next * 1000);
    };
    void run();
    return () => { alive = false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- مقاس المسرح يتغيّر بلا إعادة جلب
  }, [load, live]);

  const now = useMemo(() => (data ? playlist(data, nowMs) : null), [data, nowMs]);
  const key = now?.key ?? "";
  const endMs = now?.endMs ?? 0;
  const { idx, leftMs } = still || !now ? { idx: 0, leftMs: Infinity } : slideAt(now.items, nowMs - (live ? now.startMs : opened.current));
  const cur = now?.items[idx] ?? null;

  // ── الساعة: عند حدّ الشريحة أو العرض تماماً، وإلّا كلّ نصف دقيقة ──
  useEffect(() => {
    if (!nowMs) return;
    const real = () => Date.now() + (skew.current ?? 0);
    const late = real() - nowMs, end = endMs > nowMs ? endMs - nowMs : Infinity;
    const id = setTimeout(() => setNowMs(real()), Math.max(20, Math.min(MAX_WAIT_MS, leftMs, end) - late + 20));
    return () => clearTimeout(id);
  }, [nowMs, endMs, leftMs]);

  const size = stage ? ({ width: stage.width, height: stage.height, "--u": `${stage.height / 100}px`, "--w": `${stage.width / 100}px` } as CSSProperties) : {};
  const { image, video } = data ? pickBackground(data.background, data.kind) : { image: null, video: null };
  const shell = (children: ReactNode, shade = true) => (
    <main dir="rtl" lang="ar" data-testid="tv" className={`${s.stage} ${stage ? s.framed : ""}`} style={{ fontFamily: ui.font, color: ui.color.sidebarText, ...(image ? { backgroundImage: `url('${image}')` } : {}), ...size }}>
      {video && <video src={video} autoPlay muted loop playsInline className={`${s.fill} ${s.cover}`} />}
      {shade && <div className={s.shade} />}
      {children}
    </main>
  );
  if (!data) return shell(<div className={s.body}><p style={{ fontSize: u(3) }}>{failed ? t.unavailable : t.loadingTv}</p></div>);

  const at = `${key}:${idx}`;
  if (cur?.type === "images") return shell(<Photos key={at} urls={cur.urls} />, false);
  if (cur?.type === "ad" && cur.url) return shell(<Photos key={at} urls={[cur.url]} />, false);
  return shell(
    <>
      {data.kind === "MOSQUE" && <TopBar nameAr={data.nameAr} nowMs={nowMs} hijriAdjust={data.hijriAdjust} />}
      <div key={at} className={`${s.body} ${s.fade}`}>
        {cur?.type === "ad" && <AdText text={cur.text ?? ""} />}
        {cur?.type === "image" && <img src={cur.imageUrl} alt="" style={{ maxWidth: w(92), maxHeight: u(86), borderRadius: 24, boxShadow: ui.displayShadowImage }} />}
        {cur?.type === "program" && <ProgramSlide title={cur.programNameAr} ranking={cur.ranking} />}
        {cur?.type === "circles" && <CirclesSlide title={cur.titleAr} rows={cur.circles} />}
        {cur?.type === "home" && <HomeSlide title={cur.programNameAr} son={cur.son} top={cur.top} />}
        {!cur && <Title>{data.nameAr}</Title>}
      </div>
    </>);
}

const AdText = ({ text }: { text: string }) => (
  <div className={s.adText} style={{ fontSize: u(text.length > 160 ? 4 : text.length > 70 ? 5.2 : 7) }}>{text}</div>
);

/** الصور ملء الشاشة بلا قصّ: ما يزيد من المساحة تملؤه الصورة نفسها مموّهةً. والصورة التي تعذّرت تُخفى فتظهر الخلفيّة. */
function Photos({ urls }: { urls: string[] }) {
  return (
    <div className={`${s.photos} ${s.fade}`}>
      {urls.map((url, i) => (
        <div key={i} className={s.photo}>
          <img src={url} alt="" aria-hidden className={`${s.fill} ${s.blur}`} />
          <img src={url} alt="" className={`${s.fill} ${s.contain}`} onError={(e) => { e.currentTarget.parentElement!.style.visibility = "hidden"; }} />
        </div>
      ))}
    </div>
  );
}

function TopBar({ nameAr, nowMs, hijriAdjust }: { nameAr: string; nowMs: number; hijriAdjust: number }) {
  const day = makkahDayDate(new Date(nowMs)); // اسم اليوم من اليوم نفسه، والتاريخ بعد تعديل الرؤية
  return (
    <div className={s.top}>
      <span className={s.name}>{nameAr}</span>
      <span>
        <span className={s.clock} dir="ltr">{hhmmMakkah(new Date(nowMs))}</span><br />
        {weekday(day, "ar")} {hijriDayMonth(addDays(day, hijriAdjust), "ar")}
      </span>
    </div>
  );
}

function Title({ children }: { children: ReactNode }) {
  return <h1 style={{ fontSize: u(4.6), fontWeight: 700, margin: `0 0 ${u(2.5)}`, textAlign: "center", textShadow: ui.displayTextShadow }}>
    <span style={{ color: ui.color.goldLine }}>✦ </span>{children}<span style={{ color: ui.color.goldLine }}> ✦</span>
  </h1>;
}

// منصّة التتويج: الثلاثة الأوائل بإطاراتٍ ذهبيّ/فضّيّ/برونزيّ، ثمّ الرابع والخامس، ثمّ البقيّة بتمرير.
const PODIUM = [17, 13, 10];
function ProgramSlide({ title, ranking }: { title: string; ranking: RankItem[] }) {
  const { podium, next2, rest } = partitionRanking(ranking);
  return (
    <>
      <Title>{title}</Title>
      <div style={{ display: "flex", gap: w(2), alignItems: "flex-end", justifyContent: "center", marginBottom: u(2) }}>
        {podium.map((r) => (
          <div key={r.rank} style={{ width: w(20), display: "flex", flexDirection: "column", alignItems: "center", gap: u(0.8) }}>
            <Medallion rank={r.rank} />
            <div style={{ fontWeight: 700, fontSize: u(r.rank === 1 ? 3.2 : 2.6), textAlign: "center" }}>{r.name}</div>
            {r.badges.length > 0 && <div style={{ fontSize: u(2.2) }}>{r.badges.slice(0, 5).join(" ")}</div>}
            <div style={{ width: w(13), height: u(PODIUM[r.rank - 1] ?? 10), background: ui.color.displayGoldBar, borderTop: `3px solid ${ui.color.goldLine}`, borderRadius: "10px 10px 0 0", textAlign: "center", paddingTop: u(1.4), boxSizing: "border-box", fontWeight: 700, fontSize: u(3) }}>{arNum(r.points)}</div>
          </div>
        ))}
      </div>
      {next2.length > 0 && (
        <div style={{ display: "flex", gap: w(1.5), marginBottom: u(1.5) }}>
          {next2.map((r) => (
            <div key={r.rank} style={{ display: "flex", alignItems: "center", gap: w(1), background: ui.color.displayGlass, border: `1px solid ${ui.color.displayGoldAlpha}`, borderRadius: 14, padding: `${u(1)} ${w(1.6)}`, fontSize: u(2.4) }}>
              <span style={{ color: ui.color.goldLine, fontWeight: 700 }}>{arNum(r.rank)}</span>
              <span style={{ fontWeight: 600 }}>{r.name}</span>
              <span style={{ color: ui.color.goldLine }}>{arNum(r.points)}</span>
              {r.badges.length > 0 && <span>{r.badges.slice(0, 5).join(" ")}</span>}
            </div>
          ))}
        </div>
      )}
      {rest.length > 0 && <CalmList rows={rest.map((r) => ({ rank: r.rank, name: r.name, points: r.points, hl: false }))} />}
    </>
  );
}

function Medallion({ rank }: { rank: number }) {
  return (
    <div style={{ position: "relative", width: u(14), height: u(14) }}>
      <img src={FRAME[rank - 1] ?? FRAME[2]} alt="" aria-hidden style={{ width: "100%", height: "100%", objectFit: "contain" }} onError={(e) => { e.currentTarget.style.display = "none"; }} />
      <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: u(4), textShadow: ui.displayTextShadow }}>{arNum(rank)}</span>
    </div>
  );
}

/** منافسة الحلقات: شريطٌ لكلّ حلقةٍ بقدر متوسّط نقاط طالبها. */
function CirclesSlide({ title, rows }: { title: string; rows: CircleRow[] }) {
  const shown = rows.slice(0, 10);
  const max = Math.max(1, ...shown.map((r) => r.average));
  return (
    <>
      <Title>{title}</Title>
      <p style={{ margin: `0 0 ${u(3)}`, fontSize: u(2.4), color: ui.color.sidebarMuted }}>{t.averageNote}</p>
      <div style={{ width: w(78), display: "flex", flexDirection: "column", gap: u(1.6) }}>
        {shown.map((r) => (
          <div key={r.rank} style={{ display: "flex", alignItems: "center", gap: w(1.4), fontSize: u(2.8) }}>
            <span style={{ width: w(3), color: ui.color.goldLine, fontWeight: 700, textAlign: "center" }}>{arNum(r.rank)}</span>
            <span style={{ width: w(24), fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
            <span style={{ flex: 1, height: u(3.4), background: ui.color.displayGlass, borderRadius: 999, overflow: "hidden" }}>
              <span style={{ display: "block", height: "100%", width: `${Math.max(0, (r.average / max) * 100)}%`, background: ui.color.goldLine, borderRadius: 999 }} />
            </span>
            <span style={{ width: w(8), color: ui.color.goldLine, fontWeight: 700 }}>{arNum(r.average)}</span>
          </div>
        ))}
      </div>
    </>
  );
}

// البيت: بطاقة الابن (مُبرَزة) + العشرة الأوائل مع إبراز الابن أينما كان.
function HomeSlide({ title, son, top }: { title: string; son: Son; top: HomeTop[] }) {
  return (
    <>
      <Title>{title}</Title>
      <div style={{ background: ui.color.displayGoldBg, border: `2px solid ${ui.color.goldLine}`, borderRadius: 20, padding: `${u(2)} ${w(3)}`, marginBottom: u(2), textAlign: "center", maxWidth: w(60) }}>
        <div style={{ fontSize: u(3.2), fontWeight: 700 }}>{son.name}</div>
        <div style={{ display: "flex", gap: w(2), justifyContent: "center", marginTop: u(1), fontSize: u(2.4) }}>
          <span style={{ color: ui.color.goldLine, fontWeight: 700 }}>{arNum(son.points)} {t.pointsWord}</span>
          {son.rank != null && <span>{t.rankWord}: {arNum(son.rank)}</span>}
          <span>🔥 {arNum(son.streak)}</span>
        </div>
        {son.badges.length > 0 && <div style={{ marginTop: u(1), fontSize: u(2.6) }}>{son.badges.map((b) => b.emoji ?? "🏅").join(" ")}</div>}
        {son.motivation && <div style={{ marginTop: u(1), color: ui.color.sidebarMuted, fontSize: u(2) }}>{son.motivation}</div>}
      </div>
      <CalmList rows={top.map((r) => ({ rank: r.rank, name: r.name, points: r.points, hl: r.isSon }))} />
    </>
  );
}

// قائمةٌ هادئة بتمريرٍ آليٍّ إن طالت (تكرار المحتوى مرّتين لحلقةٍ سلسة).
interface CalmRow { rank: number; name: string; points: number; hl: boolean }
function CalmList({ rows }: { rows: CalmRow[] }) {
  const scroll = rows.length > 6;
  const row = (r: CalmRow, k: number) => (
    <div key={k} style={{ display: "flex", alignItems: "center", gap: w(1.2), padding: `${u(0.8)} ${w(1.4)}`, borderRadius: 10, fontSize: u(2.4),
      background: r.hl ? ui.color.displayGoldSoft : "transparent", border: r.hl ? `1.5px solid ${ui.color.goldLine}` : "1px solid transparent" }}>
      <span style={{ color: ui.color.goldLine, fontWeight: 700, minWidth: w(3) }}>{arNum(r.rank)}</span>
      <span style={{ fontWeight: 600, flex: 1 }}>{r.name}</span>
      <span style={{ color: ui.color.sidebarMuted }}>{arNum(r.points)}</span>
    </div>
  );
  return (
    <div style={{ width: w(62), maxHeight: u(26), overflow: "hidden", position: "relative" }}>
      <div className={scroll ? "tv-marquee" : undefined} style={scroll ? { animationDuration: `${Math.max(12, rows.length * 2.2)}s` } : undefined}>
        {rows.map(row)}
        {scroll && rows.map((r, i) => row(r, i + rows.length))}
      </div>
    </div>
  );
}
