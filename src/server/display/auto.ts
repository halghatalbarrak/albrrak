import { Gender, ProgramKey, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { programName } from "@/i18n/ar/gamification";
import { AD_SLOT, hijriOf, pickImages, type FrameAd, type FrameImage } from "@/lib/display-seasons";
import { SHOWS, segments, showWindows, type Segment, type Show } from "@/lib/display-auto";
import { addDays } from "@/lib/hijri-month";
import { makkahDayBounds, makkahDayDate } from "@/lib/makkah-day";
import { DEFAULT_VIEW, hijriAdjust, listImages, seasonDates, type ImageRow } from "./library";
import { madinahPrayerMs } from "./prayer-times";
import { circleAverages, rankCircleSlot } from "./ranking";
import { DEFAULT_SLIDE_SEC, TOP_WITH_BADGES, programRankingSlide, rankItems } from "./render";

// ═══════════════ شاشة المسجد: الجدول التلقائيّ (بند ١٠) ═══════════════
// يُرسَل للشاشة ما يكفيها إلى آخر الغد مقاطعَ متّصلةً، فتتبدّل وحدها ولو انقطع الاتّصال.

const DAYS = 2;
const SHOW_LABEL: Record<Exclude<Show, "MUDDAKIR">, string> = { ASR: "حلقات العصر", MAGHRIB: "حلقات المغرب" };

export interface ImagePlan { images: FrameImage[]; ads: FrameAd[]; perView: number; durationSec: number; /** خانة الصور المعروضة، وnull حين لا صور */ slot: string | null; year: number | null }
export interface TvSegment { startMs: number; endMs: number; show: Show | null; plan: ImagePlan | null }

/** عرض حلقات وقتٍ: ترتيبُ كلّ برنامجٍ فيها، ثمّ منافسة الحلقات. حلقات البنين وحدها: الشاشة في مسجدٍ عامّ. */
async function circlesShow(show: "ASR" | "MAGHRIB", db: PrismaClient): Promise<unknown[]> {
  const circles = await db.circle.findMany({ where: { timeSlot: show, gender: Gender.MALE, deletedAt: null }, select: { id: true, nameAr: true } });
  const out: unknown[] = [];
  for (const p of await rankCircleSlot(circles.map((c) => c.id), db))
    out.push({ type: "program", programNameAr: `${programName(p.key)} · ${SHOW_LABEL[show]}`, durationSec: DEFAULT_SLIDE_SEC, ranking: await rankItems(p.rows, db, TOP_WITH_BADGES) });
  const race = await circleAverages(circles, db);
  if (race.length > 1) out.push({ type: "circles", titleAr: `منافسة ${SHOW_LABEL[show]}`, durationSec: DEFAULT_SLIDE_SEC, circles: race });
  return out;
}

async function showSlides(show: Show, db: PrismaClient): Promise<unknown[]> {
  if (show !== "MUDDAKIR") return circlesShow(show, db);
  const program = await db.program.findUnique({ where: { key: ProgramKey.MUDDAKIR }, select: { id: true } });
  if (!program) return [];
  const s = (await programRankingSlide(program.id, db)) as { ranking: unknown[] } | null;
  return s?.ranking.length ? [s] : [];
}

/** المكتبة كلّها مرّةً واحدة، ومنها خطّة صور أيّ مقطع. */
async function imagePlanner(db: PrismaClient) {
  const [all, dates, adjust, views] = await Promise.all([
    listImages({}, db), seasonDates(db), hijriAdjust(db), db.displayYear.findMany(),
  ]);
  const frame = (i: ImageRow): FrameImage => ({ url: i.imageUrl!, durationSec: i.durationSec });
  const library = all.filter((i) => i.slot !== AD_SLOT && i.imageUrl);
  const adsOn = (day: string): FrameAd[] => all.filter((i) => i.slot === AD_SLOT && !i.hidden && i.startsOn! <= day && day <= i.endsOn!)
    .map((i) => ({ url: i.imageUrl, text: i.textAr, durationSec: i.durationSec, everyN: i.everyN ?? 3 }));
  const plan = (day: string, images: FrameImage[], slot: string | null, year: number | null): ImagePlan => {
    const v = views.find((x) => x.year === hijriOf(day, adjust).year) ?? DEFAULT_VIEW;
    return { images, ads: adsOn(day), perView: v.perView, durationSec: v.durationSec, slot: images.length ? slot : null, year };
  };
  return {
    adjust,
    at: (s: Pick<Segment, "day" | "prayer">): ImagePlan => {
      const p = pickImages(s.day, s.prayer, library, { adjust, dates });
      return plan(s.day, p.images.map(frame), p.slot, p.year);
    },
    /** استعراض خانةٍ بعينها بكلّ صورها الظاهرة. */
    slot: (day: string, slot: string, year: number | null): ImagePlan => plan(day, library.filter((i) => i.slot === slot && i.year === year && !i.hidden).map(frame), slot, year),
  };
}

const midnight = (day: string): number => makkahDayBounds(day).start.getTime();

/** مقاطع الشاشة من الآن إلى آخر الغد، وشرائح كلّ عرض. */
export async function buildTimeline(db: PrismaClient = prisma, now: Date = new Date()): Promise<{ segments: TvSegment[]; shows: Partial<Record<Show, unknown[]>> }> {
  const day = makkahDayDate(now);
  const planner = await imagePlanner(db);
  const cuts = segments(day, DAYS, midnight, (d) => madinahPrayerMs(d, planner.adjust)).filter((s) => s.endMs > now.getTime());
  const shows: Partial<Record<Show, unknown[]>> = {};
  for (const show of SHOWS) if (cuts.some((s) => s.show === show)) shows[show] = await showSlides(show, db);
  const out: TvSegment[] = [];
  for (const s of cuts) {
    // عرضٌ لا بيانات له ⟵ صور المسجد، فلا تظهر الشاشة فارغة.
    const show = s.show && shows[s.show]?.length ? s.show : null;
    const next: TvSegment = { startMs: s.startMs, endMs: s.endMs, show, plan: show ? null : planner.at(s) };
    const last = out.at(-1);
    // المقطعان المتماثلان مقطعٌ واحد: لا تعود الصور إلى أوّلها عند كلّ صلاة.
    if (last && last.show === next.show && JSON.stringify(last.plan) === JSON.stringify(next.plan)) last.endMs = next.endMs;
    else out.push(next);
  }
  return { segments: out, shows };
}

export type PreviewWhat = { show: Show } | { images: true } | { slot: string; year: number | null } | { now: true };

/** ما ستعرضه الشاشة في عرضٍ أو خانة — للاستعراض وحده، ولا يغيّر المعروض في المسجد. */
export async function previewTimeline(what: PreviewWhat, db: PrismaClient = prisma, now: Date = new Date()) {
  if ("now" in what) return buildTimeline(db, now);
  const span = { startMs: 0, endMs: Number.MAX_SAFE_INTEGER };
  if ("show" in what) {
    const slides = await showSlides(what.show, db);
    if (slides.length) return { segments: [{ ...span, show: what.show, plan: null }], shows: { [what.show]: slides } };
  }
  const planner = await imagePlanner(db);
  const day = makkahDayDate(now);
  if ("slot" in what) return { segments: [{ ...span, show: null, plan: planner.slot(day, what.slot, what.year) }], shows: {} };
  const cut = segments(day, 1, midnight, (d) => madinahPrayerMs(d, planner.adjust)).find((s) => s.startMs <= now.getTime() && now.getTime() < s.endMs)!;
  return { segments: [{ ...span, show: null, plan: planner.at(cut) }], shows: {} };
}

/** الشاشة التالية ووقتها: ما يلي الحاليّة ممّا له بيانات، وإلّا فالافتراضيّة. */
async function nextScreen(cur: TvSegment, day: string, adjust: number, shows: Partial<Record<Show, unknown[]>>, db: PrismaClient): Promise<{ show: Show | null; atMs: number } | null> {
  const has: Partial<Record<Show, boolean>> = {};
  for (let i = 0; i <= 7; i++) {
    const d = addDays(day, i);
    for (const w of showWindows(d, madinahPrayerMs(d, adjust))) {
      if (w.startMs < cur.endMs || !(has[w.show] ??= (shows[w.show] ?? (await showSlides(w.show, db))).length > 0)) continue;
      return cur.show && w.startMs > cur.endMs ? { show: null, atMs: cur.endMs } : { show: w.show, atMs: w.startMs };
    }
  }
  return cur.show ? { show: null, atMs: cur.endMs } : null;
}

/** ما تحتاجه صفحة الإدارة: الشاشة الحاليّة وإلى متى، والتالية، وأوقات اليوم، والصور الجارية. */
export async function screenToday(db: PrismaClient = prisma, now: Date = new Date()) {
  const day = makkahDayDate(now);
  const [timeline, images, adjust] = await Promise.all([
    buildTimeline(db, now), previewTimeline({ images: true }, db, now), hijriAdjust(db),
  ]);
  const cur = timeline.segments[0]!;
  return {
    serverNowMs: now.getTime(), now: { show: cur.show, untilMs: cur.endMs }, next: await nextScreen(cur, day, adjust, timeline.shows, db),
    images: images.segments[0]!.plan!,
    today: showWindows(day, madinahPrayerMs(day, adjust)),
  };
}
