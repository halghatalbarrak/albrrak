"use client";
/* eslint-disable @next/next/no-img-element -- وضع التلفاز: خلفيّاتٌ وصورٌ بأبعادٍ متغيّرة لا يناسبها next/image. */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { ui } from "@/components/ui/tokens";
import { displayAr as t } from "@/i18n/ar/display"; // نصوص الشاشة عربيّةٌ دائماً: جمهورها أهل المسجد
import { buildFrames, type Frame } from "@/lib/display-seasons";
import type { HomeTop, Payload, Slide, Son } from "@/lib/display-payload";
import { pickBackground } from "@/lib/display-tv";
import { pickActiveWindow } from "@/lib/display-schedule";
import { arNum } from "@/lib/format";
import { MosqueSlide } from "./MosqueSlide";
import m from "./mosque.module.css";
import s from "./tv.module.css";

// شاشة العرض (وضع التلفاز): تتابعُ شرائح، وتبديلٌ آليّ بين العروض وصور المسجد بحسب الوقت، وتحديثٌ وإعادة
// اتّصالٍ بإبقاء آخر بياناتٍ سليمة. يستعملها رابط الشاشة العامّ، واستعراض المدير (stage).

/** هيئة كلّ شاشةٍ من الأربع، وما سواها (الصور والإعلانات) ليليّ. */
const LOOK: Record<string, string> = { ASR: "asr", MAGHRIB: "maghrib", MUDDAKIR: "muddakir" };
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
  if (!data || data.kind === "MOSQUE") return (
    <main dir="rtl" lang="ar" data-testid="tv" data-look={LOOK[key] ?? "night"} className={`${s.stage} ${m.stage} ${m[LOOK[key] ?? "night"]} ${stage ? s.framed : ""}`} style={{ fontFamily: ui.font, ...size }}>
      {data ? <MosqueSlide key={`${key}:${idx}`} cur={cur} nameAr={data.nameAr} nowMs={nowMs} hijriAdjust={data.hijriAdjust} />
        : <div className={s.body}><p style={{ fontSize: u(3) }}>{failed ? t.unavailable : t.loadingTv}</p></div>}
    </main>
  );

  const { image, video } = pickBackground(data.background);
  return (
    <main dir="rtl" lang="ar" data-testid="tv" className={`${s.stage} ${s.home} ${stage ? s.framed : ""}`} style={{ fontFamily: ui.font, color: ui.color.sidebarText, ...(image ? { backgroundImage: `url('${image}')` } : {}), ...size }}>
      {video && <video src={video} autoPlay muted loop playsInline className={`${s.fill} ${s.cover}`} />}
      <div className={s.shade} />
      <div key={`${key}:${idx}`} className={`${s.body} ${s.fade}`}>
        {cur?.type === "home" ? <HomeSlide title={cur.programNameAr} son={cur.son} top={cur.top} /> : <Title>{data.nameAr}</Title>}
      </div>
    </main>
  );
}

function Title({ children }: { children: ReactNode }) {
  return <h1 style={{ fontSize: u(4.6), fontWeight: 700, margin: `0 0 ${u(2.5)}`, textAlign: "center", textShadow: ui.displayTextShadow }}>
    <span style={{ color: ui.color.goldLine }}>✦ </span>{children}<span style={{ color: ui.color.goldLine }}> ✦</span>
  </h1>;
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
