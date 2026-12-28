"use client";
/* eslint-disable @next/next/no-img-element -- وضع التلفاز: خلفيّاتٌ وصورٌ بأبعادٍ متغيّرة لا يناسبها next/image. */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { ui } from "@/components/ui/tokens";
import { displayAr as t } from "@/i18n/ar/display"; // نصوص الشاشة عربيّةٌ دائماً: جمهورها أهل المسجد
import { counted } from "@/i18n/plural";
import { BadgeIcon } from "@/components/BadgeIcon";
import { barAd, inBar, withBoard } from "@/lib/display-board";
import { buildFrames, type FrameAd } from "@/lib/display-seasons";
import type { HomeSon, HomeTop, Payload, Slide } from "@/lib/display-payload";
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
        {cur?.type === "home" && <HomeSlide sons={cur.sons} />}
      </div>
      <img src="/png/logo.png" alt="" className={s.logo} />
    </main>
  );
}

/** الأبناء متجاورون: لكلٍّ نقاطه وترتيبه والعشرة الأوائل معه، ومن كان خارجهم فصفّه وحده. */
function HomeSlide({ sons }: { sons: HomeSon[] }) {
  return (
    <>
      <h1 className={s.title}>{t.homeTitle}</h1>
      <div className={s.sons} style={{ "--k": sons.length } as CSSProperties}>
        {sons.map((son, i) => (
          <section key={i} className={s.son} data-testid="home-son">
            <header><b>{son.name}</b>{son.place && <span>{son.place}</span>}</header>
            {son.points > 0 ? (
              <div className={s.tiles}>
                <div><b>{arNum(son.points)}</b><span>{counted(son.points, "pointLabel", "ar")}</span></div>
                {son.rank !== null && <div><b>{arNum(son.rank)}</b><span>{t.rankWord}</span></div>}
              </div>
            ) : <p className={s.cheer}>{t.homeCheer}</p>}
            {(son.streak > 0 || son.badges.length > 0 || son.nextBadge) && (
              <div className={s.marks}>
                {son.streak > 0 && <span>🔥 {arNum(son.streak)}</span>}
                {son.badges.slice(0, MAX_BADGES).map((b, j) => <BadgeIcon key={j} badge={b} size={u(3.2)} />)}
                {son.nextBadge && <span data-testid="home-next-badge"><BadgeIcon badge={son.nextBadge} size={u(3.2)} dim /><i>{son.nextBadge.descAr}</i></span>}
              </div>
            )}
            {son.points > 0 && son.motivation && <p className={s.say}>{son.motivation}</p>}
            <div className={s.rows}>
              {son.top.map((r) => <Row key={r.rank} r={r} />)}
              {son.own && <><div className={s.dots} aria-hidden="true">•••</div><Row r={son.own} /></>}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
const MAX_BADGES = 5; // عرض العمود
const Row = ({ r }: { r: HomeTop }) => <div className={s.row} data-testid="home-row" data-son={r.isSon || undefined}><b>{arNum(r.rank)}</b><span>{r.name}</span><b>{arNum(r.points)}</b></div>;
