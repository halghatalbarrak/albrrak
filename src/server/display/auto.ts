import { DisplaySlideKind, Gender, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { programName } from "@/i18n/ar/gamification";
import { listAnnualHolidays } from "@/server/annual-holidays";
import { muddakirProgramId } from "@/server/muddakir-profile";
import { AD_SLOT, hijriOf, pickImages, type FrameAd, type FrameImage } from "@/lib/display-seasons";
import { SHOWS, segments, showWindows, type Segment, type Show } from "@/lib/display-auto";
import { type PrayerAdjust } from "@/lib/display-schedule";
import { makkahDayBounds, makkahDayDate } from "@/lib/makkah-day";
import { DEFAULT_VIEW, hijriAdjust, listImages, seasonDates, type ImageRow } from "./library";
import { madinahPrayerMs } from "./prayer-times";
import { circleAverages, rankCircleSlot } from "./ranking";
import { DEFAULT_SLIDE_SEC, TOP_WITH_BADGES, programRankingSlide, rankItems, renderDisplaySlide } from "./render";
import type { ResolvedScreen } from "./screens";

// ═══════════════ شاشة المسجد: الجدول التلقائيّ (بند ١٠) ═══════════════
// يُرسَل للشاشة ما يكفيها إلى آخر الغد مقاطعَ متّصلةً، فتتبدّل وحدها ولو انقطع الاتّصال.

const DAYS = 2;
const SHOW_LABEL: Record<Exclude<Show, "MUDDAKIR">, string> = { ASR: "حلقات العصر", MAGHRIB: "حلقات المغرب" };

export interface ImagePlan { images: FrameImage[]; ads: FrameAd[]; perView: number; durationSec: number; /** خانة الصور المعروضة، وnull حين لا صور */ slot: string | null; year: number | null }
export interface TvSegment { startMs: number; endMs: number; show: Show | null; plan: ImagePlan | null }

/** عروض حلقات وقتٍ: المجموعات المحفوظة لحلقاته إن وُجدت، وإلّا ترتيبُ كلّ برنامجٍ فيها؛ ثمّ منافسة الحلقات. */
async function circlesShow(screenId: string, show: "ASR" | "MAGHRIB", db: PrismaClient): Promise<unknown[]> {
  // العرض في مسجدٍ عامّ: حلقات البنين وحدها تُضاف تلقائيّاً. ولمن أراد غيرها مجموعةٌ محفوظة.
  const circles = await db.circle.findMany({ where: { timeSlot: show, gender: Gender.MALE, deletedAt: null }, select: { id: true, nameAr: true } });
  const all = new Map((await db.circle.findMany({ where: { deletedAt: null }, select: { id: true, timeSlot: true } })).map((c) => [c.id, c.timeSlot]));
  const [groupSlides, groups] = await Promise.all([
    db.displaySlide.findMany({ where: { screenId, active: true, kind: DisplaySlideKind.GROUP }, orderBy: { ordinal: "asc" } }),
    db.displayGroup.findMany({ where: { screenId, deletedAt: null }, select: { id: true, circleIds: true } }),
  ]);
  const mine = new Set(groups.filter((g) => { const c = g.circleIds.filter((id) => all.has(id)); return c.length > 0 && c.every((id) => all.get(id) === show); }).map((g) => g.id));
  const out: unknown[] = [];
  for (const s of groupSlides) if (s.groupId && mine.has(s.groupId)) { const r = await renderDisplaySlide(s, db); if (r) out.push(r); }
  if (!out.length) {
    for (const p of await rankCircleSlot(circles.map((c) => c.id), db))
      out.push({ type: "program", programNameAr: `${programName(p.key)} · ${SHOW_LABEL[show]}`, durationSec: DEFAULT_SLIDE_SEC, ranking: await rankItems(p.rows, db, TOP_WITH_BADGES) });
  }
  const race = await circleAverages(circles, db);
  if (race.length > 1) out.push({ type: "circles", titleAr: `منافسة ${SHOW_LABEL[show]}`, durationSec: DEFAULT_SLIDE_SEC, circles: race });
  return out;
}

export async function showSlides(screenId: string, show: Show, db: PrismaClient = prisma): Promise<unknown[]> {
  if (show !== "MUDDAKIR") return circlesShow(screenId, show, db);
  const s = (await programRankingSlide(await muddakirProgramId(db), db)) as { ranking: unknown[] } | null;
  return s?.ranking.length ? [s] : [];
}

/** المكتبة كلّها مرّةً واحدة، ومنها خطّة صور أيّ مقطع. */
async function imagePlanner(screenId: string, db: PrismaClient) {
  const [all, dates, adjust, views, saved] = await Promise.all([
    listImages({}, db), seasonDates(db), hijriAdjust(db), db.displayYear.findMany(),
    // الصور المحفوظة في شرائح الشاشة قبل هذه المكتبة: تبقى افتراضيّةً حتى يرفع المدير غيرها.
    db.displaySlide.findMany({ where: { screenId, active: true, kind: DisplaySlideKind.IMAGE, imageUrl: { not: null } }, orderBy: { ordinal: "asc" }, select: { imageUrl: true, durationSec: true } }),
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
      return plan(s.day, p.images.length ? p.images.map(frame) : saved.map((i) => ({ url: i.imageUrl!, durationSec: i.durationSec })), p.slot, p.year);
    },
    /** استعراض خانةٍ بعينها بكلّ صورها الظاهرة. */
    slot: (day: string, slot: string, year: number | null): ImagePlan => plan(day, library.filter((i) => i.slot === slot && i.year === year && !i.hidden).map(frame), slot, year),
  };
}

type ScreenRef = Pick<ResolvedScreen, "id" | "adjust">;
const midnight = (day: string): number => makkahDayBounds(day).start.getTime();

/** مقاطع الشاشة من الآن إلى آخر الغد، وشرائح كلّ عرض. */
export async function buildTimeline(screen: ScreenRef, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ segments: TvSegment[]; shows: Partial<Record<Show, unknown[]>> }> {
  const day = makkahDayDate(now);
  const [holidays, planner] = await Promise.all([listAnnualHolidays(db), imagePlanner(screen.id, db)]);
  const cuts = segments(day, DAYS, midnight, (d) => madinahPrayerMs(d, screen.adjust as PrayerAdjust, planner.adjust), holidays).filter((s) => s.endMs > now.getTime());
  const shows: Partial<Record<Show, unknown[]>> = {};
  for (const show of SHOWS) if (cuts.some((s) => s.show === show)) shows[show] = await showSlides(screen.id, show, db);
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
export async function previewTimeline(screen: ScreenRef, what: PreviewWhat, db: PrismaClient = prisma, now: Date = new Date()) {
  if ("now" in what) return buildTimeline(screen, db, now);
  const span = { startMs: 0, endMs: Number.MAX_SAFE_INTEGER };
  if ("show" in what) {
    const slides = await showSlides(screen.id, what.show, db);
    if (slides.length) return { segments: [{ ...span, show: what.show, plan: null }], shows: { [what.show]: slides } };
  }
  const planner = await imagePlanner(screen.id, db);
  const day = makkahDayDate(now);
  if ("slot" in what) return { segments: [{ ...span, show: null, plan: planner.slot(day, what.slot, what.year) }], shows: {} };
  const cut = segments(day, 1, midnight, (d) => madinahPrayerMs(d, screen.adjust as PrayerAdjust, planner.adjust)).find((s) => s.startMs <= now.getTime() && now.getTime() < s.endMs)!;
  return { segments: [{ ...span, show: null, plan: planner.at(cut) }], shows: {} };
}

/** ما تحتاجه صفحة الإدارة: المعروض الآن وإلى متى، وجدول اليوم، والصور الجارية. */
export async function screenToday(screen: ScreenRef, db: PrismaClient = prisma, now: Date = new Date()) {
  const day = makkahDayDate(now);
  const [timeline, images, holidays, adjust] = await Promise.all([
    buildTimeline(screen, db, now), previewTimeline(screen, { images: true }, db, now), listAnnualHolidays(db), hijriAdjust(db),
  ]);
  const cur = timeline.segments[0]!;
  const prayers = madinahPrayerMs(day, screen.adjust as PrayerAdjust, adjust);
  return {
    now: { show: cur.show, untilMs: cur.endMs, next: timeline.segments[1] ? { show: timeline.segments[1].show } : null },
    images: images.segments[0]!.plan!,
    prayers, today: showWindows(day, prayers, holidays), holiday: holidays.find((h) => h.startsOn <= day && day <= h.endsOn)?.nameAr ?? null,
  };
}
