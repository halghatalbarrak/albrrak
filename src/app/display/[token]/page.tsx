"use client";
/* eslint-disable @next/next/no-img-element -- وضع التلفاز: خلفيّاتٌ وصورٌ زخرفيّةٌ بأبعادٍ متغيّرة لا يناسبها next/image. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

import { ui } from "@/components/ui";
import { arNum } from "@/lib/format";
import { partitionRanking, pickBackground } from "@/lib/display-tv";
import { pickActiveWindow } from "@/lib/display-schedule";
import { useT } from "@/i18n/useT";

// صفحة العرض بملء الشاشة (وضع التلفاز، ش٤) — عامّةٌ بلا دخول. تتابعُ شرائح، تحديثٌ آليّ وإعادة
// اتّصالٍ بإبقاء آخر بياناتٍ سليمة، بلا تسرّب ذاكرة (مؤقّتاتٌ مرجعيّةٌ تُنظَّف). الهوية الجديدة.

interface RankItem { rank: number; name: string; points: number; badges: string[] }
interface HomeTop { rank: number; name: string; points: number; isSon: boolean }
interface Son { name: string; points: number; rank: number | null; streak: number; motivation: string | null; badges: { nameAr: string; emoji: string | null }[] }
type Slide =
  | { type: "program"; programNameAr: string; durationSec: number; ranking: RankItem[] }
  | { type: "home"; programNameAr: string; durationSec: number; son: Son; top: HomeTop[] }
  | { type: "image"; imageUrl: string; durationSec: number };
interface ScheduleWindow { startMs: number; endMs: number; slides: Slide[] }
interface Payload { kind: "MOSQUE" | "HOME"; nameAr: string; refreshSec: number; background: { url: string; type: "IMAGE" | "VIDEO" } | null; slides: Slide[]; schedules?: ScheduleWindow[]; dayEndsMs?: number; prayerTimes?: Record<string, string> }

const FRAME = ["/brand/badge-frame-gold.webp", "/brand/badge-frame-silver.webp", "/brand/badge-frame-bronze.webp"];
const MIN_REFRESH = 60, MAX_BACKOFF = 300;

export default function DisplayTvPage() {
  const t = useT("display");
  const token = String((useParams() as { token?: string }).token ?? "");
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);
  const [idx, setIdx] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [reloadKey, setReloadKey] = useState(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoff = useRef(0);

  // ── التحديث الآليّ وإعادة الاتّصال (مؤقّتٌ تكراريّ لا interval، فلا تراكم) ──
  const scheduleRefresh = useCallback((secs: number) => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/display/${token}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as Payload;
        setData(j); setFailed(false); backoff.current = 0;
        scheduleRefresh(Math.max(MIN_REFRESH, j.refreshSec));
      } catch {
        // إبقاء آخر بياناتٍ سليمة؛ تراجعٌ أُسّيٌّ مع سقف.
        setFailed((prev) => (data == null ? true : prev));
        backoff.current = Math.min(MAX_BACKOFF, (backoff.current || MIN_REFRESH) * 2);
        scheduleRefresh(backoff.current);
      }
    }, Math.max(5, secs) * 1000);
  }, [token, data]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/display/${token}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as Payload;
        if (!alive) return;
        setData(j); setFailed(false);
        scheduleRefresh(Math.max(MIN_REFRESH, j.refreshSec));
      } catch { if (alive) { setFailed(true); scheduleRefresh(MIN_REFRESH); } }
    })();
    return () => { alive = false; if (refreshTimer.current) clearTimeout(refreshTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, reloadKey]);

  // ── نبضة الدقيقة (§١٠): لإعادة حساب الموعد الحاليّ في المتصفّح كل دقيقة ──
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // ── إعادة الجلب عند منتصف الليل بتوقيت مكّة (§١٠): جدولُ اليوم الجديد بلا إعادة تشغيل ──
  useEffect(() => {
    if (!data?.dayEndsMs) return;
    const ms = data.dayEndsMs - Date.now() + 2000;
    if (ms <= 0) return;
    const id = setTimeout(() => setReloadKey((k) => k + 1), ms);
    return () => clearTimeout(id);
  }, [data?.dayEndsMs]);

  // ── الموعد الحاليّ يغلب الدورة الافتراضيّة (§١٠)؛ الأعلى ترتيباً أوّلاً ──
  const active = useMemo(() => pickActiveWindow(data?.schedules ?? [], nowMs), [data, nowMs]);
  const slides = useMemo(() => (active ? active.slides : (data?.slides ?? [])), [active, data]);
  const activeKey = active ? `s:${active.startMs}` : "default";
  useEffect(() => { setIdx(0); }, [activeKey]);

  // ── تتابع الشرائح (مؤقّتٌ واحدٌ يُنظَّف) ──
  useEffect(() => {
    if (slides.length === 0) return;
    const cur = idx % slides.length;
    const dur = Math.max(5, (slides[cur] as { durationSec?: number }).durationSec ?? 20);
    slideTimer.current = setTimeout(() => setIdx((i) => (i + 1) % slides.length), dur * 1000);
    return () => { if (slideTimer.current) clearTimeout(slideTimer.current); };
  }, [idx, slides]);

  if (!data) return <Fullscreen bg={null}><p style={{ color: ui.color.sidebarText }}>{failed ? t("unavailable") : t("loadingTv")}</p></Fullscreen>;

  const { image: bg, video: bgVideo } = pickBackground(data.background, data.kind);
  const slide = slides.length ? slides[idx % slides.length] : null;

  return (
    <Fullscreen bg={bg} video={bgVideo}>
      {slide?.type === "image" && <img src={slide.imageUrl} alt="" style={{ maxWidth: "92vw", maxHeight: "86vh", borderRadius: 24, boxShadow: ui.displayShadowImage }} />}
      {slide?.type === "program" && <ProgramSlide slide={slide} />}
      {slide?.type === "home" && <HomeSlide slide={slide} />}
      {!slide && <p style={{ color: ui.color.sidebarText, fontSize: 28 }}>{data.nameAr}</p>}
    </Fullscreen>
  );
}

// ── الهيكل بملء الشاشة بالخلفيّة ──
function Fullscreen({ children, bg, video }: { children: React.ReactNode; bg: string | null; video?: string | null }) {
  return (
    <main dir="rtl" style={{ position: "fixed", inset: 0, overflow: "hidden", fontFamily: ui.font, display: "flex", alignItems: "center", justifyContent: "center",
      background: bg ? `${ui.color.sidebar} url('${bg}') center/cover no-repeat` : ui.color.displayBgGrad }}>
      {video && <video src={video} autoPlay muted loop playsInline style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />}
      {/* حجابٌ داكنٌ لقراءة النصّ فوق الخلفيّة */}
      <div style={{ position: "absolute", inset: 0, background: ui.color.displayOverlay }} />
      <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "3vh 3vw" }}>
        {children}
      </div>
    </main>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return <h1 style={{ color: ui.color.sidebarText, fontSize: "4vh", fontWeight: 700, margin: "0 0 2.5vh", textAlign: "center", textShadow: ui.displayTextShadow }}>
    <span style={{ color: ui.color.goldLine }}>✦ </span>{children}<span style={{ color: ui.color.goldLine }}> ✦</span>
  </h1>;
}

// منصّة التتويج: الثلاثة الأوائل بإطاراتٍ ذهبيّ/فضّيّ/برونزيّ، ثمّ الرابع والخامس، ثمّ البقيّة بتمرير.
function ProgramSlide({ slide }: { slide: { programNameAr: string; ranking: RankItem[] } }) {
  const { podium, next2, rest } = partitionRanking(slide.ranking);
  const heights = new Map([[1, "20vh"], [2, "16vh"], [3, "13vh"]]);
  return (
    <>
      <Title>{slide.programNameAr}</Title>
      <div style={{ display: "flex", gap: "2vw", alignItems: "flex-end", justifyContent: "center", marginBottom: "2vh" }}>
        {podium.map((r) => (
          <div key={r.rank} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.8vh" }}>
            <Medallion rank={r.rank} />
            <div style={{ color: ui.color.sidebarText, fontWeight: 700, fontSize: "2.4vh", textAlign: "center", maxWidth: "20vw" }}>{r.name}</div>
            <div style={{ color: ui.color.goldLine, fontWeight: 700, fontSize: "2.2vh" }}>{arNum(r.points)}</div>
            {r.badges.length > 0 && <div style={{ fontSize: "2.2vh" }}>{r.badges.slice(0, 5).join(" ")}</div>}
            <div style={{ width: "10vw", height: heights.get(r.rank), background: ui.color.displayGoldBar, borderTop: `3px solid ${ui.color.goldLine}`, borderRadius: "6px 6px 0 0" }} />
          </div>
        ))}
      </div>
      {next2.length > 0 && (
        <div style={{ display: "flex", gap: "1.5vw", marginBottom: "1.5vh" }}>
          {next2.map((r) => (
            <div key={r.rank} style={{ display: "flex", alignItems: "center", gap: "1vw", background: ui.color.displayGlass, border: `1px solid ${ui.color.displayGoldAlpha}`, borderRadius: 14, padding: "1vh 1.6vw" }}>
              <span style={{ color: ui.color.goldLine, fontWeight: 700, fontSize: "2.4vh" }}>{arNum(r.rank)}</span>
              <span style={{ color: ui.color.sidebarText, fontWeight: 600, fontSize: "2.2vh" }}>{r.name}</span>
              <span style={{ color: ui.color.goldLine, fontSize: "2vh" }}>{arNum(r.points)}</span>
              {r.badges.length > 0 && <span style={{ fontSize: "2vh" }}>{r.badges.slice(0, 5).join(" ")}</span>}
            </div>
          ))}
        </div>
      )}
      {rest.length > 0 && <CalmList rows={rest.map((r) => ({ rank: r.rank, name: r.name, points: r.points, hl: false }))} />}
    </>
  );
}

function Medallion({ rank }: { rank: number }) {
  const frame = FRAME[rank - 1] ?? FRAME[2];
  return (
    <div style={{ position: "relative", width: "11vw", maxWidth: 140, aspectRatio: "1" }}>
      <img src={frame} alt="" aria-hidden style={{ width: "100%", height: "100%", objectFit: "contain" }} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
      <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: ui.color.displayOnGold, fontWeight: 800, fontSize: "3.4vh" }}>{arNum(rank)}</span>
    </div>
  );
}

// البيت: بطاقة الابن (مُبرَزة) + العشرة الأوائل مع إبراز الابن أينما كان.
function HomeSlide({ slide }: { slide: { programNameAr: string; son: Son; top: HomeTop[] } }) {
  const t = useT("display");
  const { son } = slide;
  return (
    <>
      <Title>{slide.programNameAr}</Title>
      <div style={{ background: ui.color.displayGoldBg, border: `2px solid ${ui.color.goldLine}`, borderRadius: 20, padding: "2vh 3vw", marginBottom: "2vh", textAlign: "center", maxWidth: "60vw" }}>
        <div style={{ color: ui.color.sidebarText, fontSize: "3.2vh", fontWeight: 700 }}>{son.name}</div>
        <div style={{ display: "flex", gap: "2vw", justifyContent: "center", marginTop: "1vh", color: ui.color.sidebarText, fontSize: "2.4vh" }}>
          <span style={{ color: ui.color.goldLine, fontWeight: 700 }}>{arNum(son.points)} {t("pointsWord")}</span>
          {son.rank != null && <span>{t("rankWord")}: {arNum(son.rank)}</span>}
          <span>🔥 {arNum(son.streak)}</span>
        </div>
        {son.badges.length > 0 && <div style={{ marginTop: "1vh", fontSize: "2.6vh" }}>{son.badges.map((b) => b.emoji ?? "🏅").join(" ")}</div>}
        {son.motivation && <div style={{ marginTop: "1vh", color: ui.color.sidebarMuted, fontSize: "2vh" }}>{son.motivation}</div>}
      </div>
      <CalmList rows={slide.top.map((r) => ({ rank: r.rank, name: r.name, points: r.points, hl: r.isSon }))} />
    </>
  );
}

// قائمةٌ هادئة بتمريرٍ آليٍّ إن طالت (تكرار المحتوى مرّتين لحلقةٍ سلسة).
function CalmList({ rows }: { rows: { rank: number; name: string; points: number; hl: boolean }[] }) {
  const scroll = rows.length > 8;
  const dur = Math.max(12, rows.length * 2.2);
  const Row = (r: { rank: number; name: string; points: number; hl: boolean }, k: number) => (
    <div key={k} style={{ display: "flex", alignItems: "center", gap: "1.2vw", padding: "0.8vh 1.4vw", borderRadius: 10,
      background: r.hl ? ui.color.displayGoldSoft : "transparent", border: r.hl ? `1.5px solid ${ui.color.goldLine}` : "1px solid transparent", fontSize: "2.2vh" }}>
      <span style={{ color: ui.color.goldLine, fontWeight: 700, minWidth: "3vw" }}>{arNum(r.rank)}</span>
      <span style={{ color: ui.color.sidebarText, fontWeight: 600, flex: 1 }}>{r.name}</span>
      <span style={{ color: ui.color.sidebarMuted }}>{arNum(r.points)}</span>
    </div>
  );
  return (
    <div style={{ width: "62vw", maxHeight: "34vh", overflow: "hidden", position: "relative" }}>
      <div className={scroll ? "tv-marquee" : undefined} style={scroll ? { animationDuration: `${dur}s` } : undefined}>
        {rows.map(Row)}
        {scroll && rows.map((r, i) => Row(r, i + rows.length))}
      </div>
    </div>
  );
}
