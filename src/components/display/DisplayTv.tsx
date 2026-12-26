"use client";
/* eslint-disable @next/next/no-img-element -- وضع التلفاز: خلفيّاتٌ وصورٌ بأبعادٍ متغيّرة لا يناسبها next/image. */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { ui } from "@/components/ui/tokens";
import { displayAr as t } from "@/i18n/ar/display"; // نصوص الشاشة عربيّةٌ دائماً: جمهورها أهل المسجد
import { BadgeIcon } from "@/components/BadgeIcon";
import { barAd, inBar, withBoard } from "@/lib/display-board";
import { buildFrames, type FrameAd } from "@/lib/display-seasons";
import type { HomeTop, Payload, Slide, Son } from "@/lib/display-payload";
import { pickBackground, stepAt, stepsOf } from "@/lib/display-tv";
import { pickActiveWindow } from "@/lib/display-schedule";
import { arNum } from "@/lib/format";
import { MosqueBoard } from "./MosqueBoard";
import { MosqueSlide } from "./MosqueSlide";
import m from "./mosque.module.css";
import s from "./tv.module.css";

// شاشة العرض (وضع التلفاز): تتابعُ شرائح، وتبديلٌ آليّ بين العروض وصور المسجد بحسب الوقت، وتحديثٌ وإعادة
// اتّصالٍ بإبقاء آخر بياناتٍ سليمة. يستعملها رابط الشاشة العامّ، واستعراض المدير (stage).

/** هيئة كلّ شاشةٍ من الأربع، وما سواها (الصور والإعلانات) ليليّ. */
const LOOK: Record<string, string> = { ASR: "asr", MAGHRIB: "maghrib", MUDDAKIR: "muddakir" };
const MIN_REFRESH = 60, MAX_BACKOFF = 300, MAX_WAIT_MS = 30_000;
const u = (n: number): string => `calc(var(--u) * ${n})`;
const w = (n: number): string => `calc(var(--w) * ${n})`;

/** ما يُعرض في لحظة: مفتاحه وشرائحه وبدايته وحدُّه. */
function playlist(data: Payload, nowMs: number): { key: string; items: (Slide | ReturnType<typeof withBoard>[number])[]; ads?: FrameAd[]; startMs: number; endMs: number } {
  if (data.kind === "HOME") return { key: "home", items: data.slides, startMs: 0, endMs: 0 };
  // انقطع الاتّصال حتى انتهى الجدول ⟵ آخر مقطعٍ معروف، فلا تظهر فارغة.
  const seg = pickActiveWindow(data.segments, nowMs) ?? data.segments[data.segments.length - 1]!;
  if (seg.show) return { key: seg.show, items: data.shows[seg.show] ?? [], startMs: seg.startMs, endMs: seg.endMs };
  const p = seg.plan!;
  return { key: JSON.stringify(p), ads: p.ads, startMs: 0,
    items: data.prayers ? withBoard(buildFrames(p.images, p.ads.filter((a) => !inBar(a)), p.perView, p.durationSec)) : buildFrames(p.images, p.ads, p.perView, p.durationSec), endMs: seg.endMs };
}

/** موضع الشاشة في دورتها، والانتقال إلى ما قبله أو بعده بلا انتظار. */
export interface StepControl { at: number; total: number; go: (by: 1 | -1) => void }

interface Props {
  /** أوّل شريحةٍ وحدها بلا تتابع (الصورة المصغّرة). */ still?: boolean;
  /** لأزرار الاستعراض: يُبلَّغ بالموضع كلّما تبدّل. */ onStep?: (c: StepControl) => void;
  /** جلب البيانات. */ load: () => Promise<Response>;
  /** تحديثٌ مستمرّ (التلفاز)، أو مرّةٌ واحدة (الاستعراض). */ live?: boolean;
  /** مقاس المسرح في الاستعراض. */ stage?: { width: number; height: number };
}

export function DisplayTv({ load, live = true, still = false, stage, onStep }: Props) {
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
  const steps = useMemo(() => stepsOf(now?.items ?? []), [now]);
  const { at, inMs, leftMs } = stepAt(still ? [] : steps, nowMs - (live ? now?.startMs ?? 0 : opened.current));
  const { idx, page } = steps[at] ?? { idx: 0, page: 0 };
  const cur = now?.items[idx] ?? null;
  /** الاستعراض: يبدأ الهدف من أوّله، ثمّ يكمل التتابع منه. */
  const go = (by: 1 | -1) => {
    const to = (at + by + steps.length) % steps.length, real = Date.now() + (skew.current ?? 0);
    opened.current = real - steps.slice(0, to).reduce((sum, x) => sum + x.ms, 0);
    setNowMs(real);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- go يتبع الموضع والشرائح وحدهما
  useEffect(() => { if (steps.length) onStep?.({ at, total: steps.length, go }); }, [at, steps, onStep]);

  // ── الساعة: عند حدّ الشريحة أو العرض أو الدقيقة تماماً، وعند تبدّل إعلان الشريط ──
  const bar = cur?.type === "board" ? now?.ads?.filter(inBar).length ?? 0 : 0;
  useEffect(() => {
    if (!nowMs) return;
    const real = () => Date.now() + (skew.current ?? 0);
    const late = real() - nowMs, end = endMs > nowMs ? endMs - nowMs : Infinity;
    const id = setTimeout(() => setNowMs(real()), Math.max(20, Math.min(MAX_WAIT_MS, 60_000 - nowMs % 60_000, bar > 1 ? 10_000 - nowMs % 10_000 : Infinity, leftMs, end) - late + 20));
    return () => clearTimeout(id);
  }, [nowMs, endMs, leftMs, bar]);

  const size = stage ? ({ width: stage.width, height: stage.height, "--u": `${stage.height / 100}px`, "--w": `${stage.width / 100}px` } as CSSProperties) : {};
  if (!data || data.kind === "MOSQUE") return (
    <main dir="rtl" lang="ar" data-testid="tv" data-look={LOOK[key] ?? "night"} className={`${s.stage} ${m.stage} ${m[LOOK[key] ?? "night"]} ${stage ? s.framed : ""}`} style={{ fontFamily: ui.font, ...size }}>
      {!data ? <div className={s.body}><p style={{ fontSize: u(3) }}>{failed ? t.unavailable : t.loadingTv}</p></div>
        : cur?.type === "board" ? <MosqueBoard prayers={data.prayers!} ad={barAd(now?.ads ?? [], nowMs)} nowMs={nowMs} hijriAdjust={data.hijriAdjust} />
        : <MosqueSlide key={`${key}:${idx}`} cur={cur} page={page} pageInMs={still ? null : inMs} nameAr={data.nameAr} nowMs={nowMs} hijriAdjust={data.hijriAdjust} />}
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
      <img src="/png/logo.png" alt="" className={s.logo} />
    </main>
  );
}

/** لوحةٌ داكنة تحت النصّ: الخلفيّة صورةٌ فاتحة. */
const PANEL = `color-mix(in srgb, ${ui.color.sidebar} 85%, transparent)`;

function Title({ children }: { children: ReactNode }) {
  return <h1 style={{ fontSize: u(6), fontWeight: 700, margin: `0 0 ${u(2.5)}`, textAlign: "center", textShadow: ui.displayTextShadow }}>
    <span style={{ color: ui.color.goldLine }}>✦ </span>{children}<span style={{ color: ui.color.goldLine }}> ✦</span>
  </h1>;
}

// البيت: بطاقة الابن (مُبرَزة) + العشرة الأوائل مع إبراز الابن أينما كان.
function HomeSlide({ title, son, top }: { title: string; son: Son; top: HomeTop[] }) {
  return (
    <>
      <Title>{title}</Title>
      <div style={{ background: PANEL, border: `${u(0.3)} solid ${ui.color.goldLine}`, borderRadius: 20, padding: `${u(2)} ${w(3)}`, marginBottom: u(2), textAlign: "center", minWidth: w(40), maxWidth: w(80) }}>
        <div style={{ fontSize: u(5), fontWeight: 700 }}>{son.name}</div>
        <div style={{ display: "flex", gap: w(2), justifyContent: "center", marginTop: u(1), fontSize: u(3.4) }}>
          {son.points > 0 && <span style={{ color: ui.color.goldLine, fontWeight: 700 }}>{arNum(son.points)} {t.pointsWord}</span>}
          {son.rank != null && <span>{t.rankWord}: {arNum(son.rank)}</span>}
          {son.streak > 0 && <span>🔥 {arNum(son.streak)}</span>}
        </div>
        {(son.badges.length > 0 || son.nextBadge) && (
          <div style={{ marginTop: u(1), display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: w(0.6), fontSize: u(2.6) }}>
            {son.badges.map((b, i) => <BadgeIcon key={i} badge={b} size={u(4.4)} />)}
            {son.nextBadge && <span data-testid="home-next-badge" style={{ display: "inline-flex", alignItems: "center", gap: w(0.6) }}><BadgeIcon badge={son.nextBadge} size={u(4.4)} dim />{son.nextBadge.descAr}</span>}
          </div>
        )}
        {son.motivation && <div style={{ marginTop: u(1), fontSize: u(2.8) }}>{son.motivation}</div>}
      </div>
      <CalmList rows={top.map((r) => ({ rank: r.rank, name: r.name, points: r.points, hl: r.isSon }))} />
    </>
  );
}

// العشرة الأوائل كلّهم معاً في عمودين، بلا تمريرٍ يقصّ الصفوف.
function CalmList({ rows }: { rows: { rank: number; name: string; points: number; hl: boolean }[] }) {
  if (!rows.length) return null;
  return (
    <div style={{ width: w(80), display: "grid", gridAutoFlow: "column", gridTemplateRows: `repeat(${Math.ceil(rows.length / 2)}, auto)`, gridAutoColumns: "minmax(0,1fr)", gap: `${u(1)} ${w(1.5)}` }}>
      {rows.map((r) => (
        <div key={r.rank} data-testid="home-row" style={{ display: "flex", alignItems: "center", gap: w(1.2), padding: `${u(1.1)} ${w(1.4)}`, borderRadius: u(1.6), fontSize: u(3.2), background: PANEL, border: `${u(0.3)} solid ${r.hl ? ui.color.goldLine : "transparent"}` }}>
          <span style={{ color: ui.color.goldLine, fontWeight: 700, minWidth: w(3) }}>{arNum(r.rank)}</span>
          <span style={{ fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
          <span style={{ fontWeight: 700 }}>{arNum(r.points)}</span>
        </div>
      ))}
    </div>
  );
}
