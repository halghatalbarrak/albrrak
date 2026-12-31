import { MuddakirFaceState, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  deriveStages,
  memorizationOrder,
  remainingFaces,
  juzBoundsFromHizb,
  makkahDayDate,
  stageForPage,
  type HizbRow,
  type MushafFaceData,
} from "@/lib/muddakir";

import { getProgramSetting } from "./settings";
import { muddakirProgramId } from "./muddakir-profile";
import { applyDueTrackChange, getDayStatus, loadDayEngineSettings, todayPlan, type TodayPlan, recent } from "./muddakir-day";
import { latestPositionChange } from "./muddakir-order";
import { getStageProgress, type StageProgress } from "./muddakir-stages";
import { gamiSummary, type GamiSummary } from "./gamification/journey";
import { deriveWard, getWardView } from "./muddakir-ward";
import { aerr } from "./errors";
import { pendingTrackRequest } from "./muddakir-track-pending";
import { pendingPledge } from "./muddakir-pledge";
import { hafizStop } from "./quran-day-suspension";

// عرض يوم الحافظ الكامل (المرحلة ٥): رأسٌ (المرحلة/الأجزاء/موضع الوجه/المسار/التقدّم) + تذكير اللقاء
// + خطّة اليوم + الحالة + قضاء الأمس + الإعدادات اللازمة للعدّادات. يُقرأ مرّةً ويُخزَّن للعمل بلا إنترنت.

const MS_DAY = 86_400_000;
const isoOf = (d: Date): string => d.toISOString().slice(0, 10);

export interface HafizTodayView {
  dayDate: string;
  /** وقت آخر ضبطٍ للموضع: عدّادات الجديد قبله لا تُحسب على الجهاز. */
  positionSetAt: string | null;
  track: number;
  reviewOnly: boolean;
  stage: { number: number; startJuz: number; endJuz: number; faceInStage: number; stageTotal: number; currentPage: number } | null;
  meeting: { day: string; facesToRead: number };
  status: string;
  plan: TodayPlan;
  settings: { newReps: number; firstCleanReps: number; yesterdayReps: number; treatmentLineReps: number };
  trackChange: { tracks: number[]; pendingTrack: number | null; effectiveFrom: string | null; requestedTrack: number | null };
  stageProgress: StageProgress | null; // ختام المرحلة (§٧): جاهزيّة السرد (null إن لم تُبذر بيانات المصحف)
  gami: GamiSummary | null; // ملخّص التلعيب (للعمل بلا إنترنت) — null إن تعذّر
  // §١٣: مُعين التسميع Tilawa
  tilawaEnabled: boolean;
  tilawaModelSize: "full" | "lite";
  faceRanges: Record<number, { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }>;
  // §١٣ PR3: خريطة أسطر الربط والمراجعة (page → سطور) للمُحدِّد
  lineMapForTilawa: Record<number, { lineNo: number; startSurah: number; startAyah: number; endSurah: number; endAyah: number }[]>;
}

/** يبني عرض يوم الحافظ. `now` محقونٌ (توقيت مكّة)، و`today` يُشتقّ منه. */
export async function getHafizTodayView(studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<HafizTodayView> {
  const today = makkahDayDate(now);
  await applyDueTrackChange(db, studentId, today); // المسار المُقرَّ يُطبَّق من يومه
  const profile = await db.muddakirProfile.findUnique({ where: { studentId } });
  if (!profile) throw new Error("لا ملفّ مُدَّكِرٍ للحافظ.");

  const programId = await muddakirProgramId(db);
  const engine = await loadDayEngineSettings(db, programId);
  const stageJuzSetting = await getProgramSetting(programId, "stageJuzCount", db);
  const juzCount = typeof stageJuzSetting === "number" && stageJuzSetting > 0 ? stageJuzSetting : 5;
  const meetingSetting = await getProgramSetting(programId, "meetingDay", db);
  const meetingDay = typeof meetingSetting === "string" ? meetingSetting : "WEDNESDAY";

  const plan = await todayPlan(studentId, today, db, now);
  const status = await getDayStatus(db, studentId, today, now);

  // الرأس: المرحلة بالصفحات (§١) وموضع الوجه الحاليّ.
  let stage: HafizTodayView["stage"] = null;
  const moved = await latestPositionChange(db, studentId);
  const faces = await db.muddakirFace.findMany({ where: { studentId }, select: { page: true, state: true, firstMemorizedOn: true } });
  const memorized = new Set(faces.filter((f) => f.state !== MuddakirFaceState.NEW).map((f) => f.page));
  try {
    const hizb = (await db.hizbBoundary.findMany()) as unknown as HizbRow[];
    const mushaf = (await db.mushafFace.findMany({ select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } })) as MushafFaceData[];
    if (hizb.length && mushaf.length) {
      const stages = deriveStages(mushaf, juzCount, juzBoundsFromHizb(hizb));
      const currentPage = remainingFaces(stages, profile.fromNas, memorized, moved?.start ?? null)[0] ?? memorizationOrder(stages, profile.fromNas).at(-1)!;
      const n = stageForPage(stages, currentPage) ?? 1;
      const s = stages[n - 1];
      const total = s.endPage - s.startPage + 1;
      const inStage = [...memorized].filter((p) => p >= s.startPage && p <= s.endPage).length; // ترتيبه بعدد ما حُفظ من المرحلة
      stage = { number: n, startJuz: s.startJuz, endJuz: s.endJuz, faceInStage: Math.min(total, inStage + 1), stageTotal: total, currentPage };
    }
  } catch { /* بيانات المصحف/الأحزاب غير مبذورة — رأسٌ مبسّط */ }

  // أوجهٌ سيقرؤها في اللقاء = محفوظُ آخر سبعة أيّام (§٦).
  const weekAgo = isoOf(new Date(new Date(`${today}T00:00:00Z`).getTime() - 6 * MS_DAY));
  const facesToRead = faces.filter((f) => recent(f.state) && f.firstMemorizedOn && isoOf(f.firstMemorizedOn) >= weekAgo).length;

  const treat = await getProgramSetting(programId, "treatmentLineReps", db);
  const settings = {
    newReps: engineNum(engine.newReps, 30), firstCleanReps: engine.firstCleanReps, yesterdayReps: engine.yesterdayReps,
    treatmentLineReps: typeof treat === "number" && treat > 0 ? treat : 10,
  };

  // تغيير المسار (§٤٫١): المسارات المتاحة، والمعلّق المُقرَّ، وآخر طلبٍ لم يُقرَّ بعد.
  const tracksSetting = await getProgramSetting(programId, "tracks", db);
  const tracks = Array.isArray(tracksSetting) ? tracksSetting.filter((x): x is number => typeof x === "number") : [1, 2, 3];
  const requestedTrack = (await pendingTrackRequest(db, studentId, profile))?.track ?? null;
  const trackChange = { tracks, pendingTrack: profile.pendingTrack, effectiveFrom: profile.effectiveFrom ? isoOf(profile.effectiveFrom) : null, requestedTrack };
  let stageProgress: StageProgress | null = null;
  try { stageProgress = await getStageProgress(studentId, db); } catch { /* بيانات المصحف/الأحزاب غير مبذورة */ }

  let gami: GamiSummary | null = null;
  try { gami = await gamiSummary(studentId, db, now); } catch { /* التلعيب اختياريّ — لا يُعطّل اليوم */ }

  // §١٣: مُعين التسميع — مفعَّل إن فعَّله البرنامج وفعَّله الحافظ نفسه.
  const programTilawaEnabled = await getProgramSetting(programId, "tilawaEnabled", db);
  const tilawaEnabled = programTilawaEnabled === true && profile.tilawaEnabled;
  const tilawaModelSizeSetting = await getProgramSetting(programId, "tilawaModelSize", db);
  const tilawaModelSize: "full" | "lite" = tilawaModelSizeSetting === "lite" ? "lite" : "full";
  const faceRanges: Record<number, { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }> = {};
  if (tilawaEnabled) {
    const planPages = [...plan.newFaces, ...plan.yesterday];
    if (planPages.length > 0) {
      const faceRows = await db.mushafFace.findMany({
        where: { page: { in: planPages } },
        select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true },
      });
      for (const r of faceRows) faceRanges[r.page] = { fromSurah: r.fromSurah, fromAyah: r.fromAyah, toSurah: r.toSurah, toAyah: r.toAyah };
    }
  }

  // §١٣ PR3: خريطة أسطر الربط والمراجعة للمُحدِّد (TilawaLocator).
  const lineMapForTilawa: Record<number, { lineNo: number; startSurah: number; startAyah: number; endSurah: number; endAyah: number }[]> = {};
  if (tilawaEnabled) {
    const locatorPages = [...new Set([...plan.ribat, ...plan.reviewSlice])];
    if (locatorPages.length > 0) {
      const lineRows = await db.mushafLine.findMany({
        where: { page: { in: locatorPages } },
        orderBy: [{ page: "asc" }, { lineNo: "asc" }],
        select: { page: true, lineNo: true, startSurah: true, startAyah: true, endSurah: true, endAyah: true },
      });
      for (const r of lineRows) {
        (lineMapForTilawa[r.page] ??= []).push({
          lineNo: r.lineNo, startSurah: r.startSurah, startAyah: r.startAyah, endSurah: r.endSurah, endAyah: r.endAyah,
        });
      }
    }
  }

  return {
    dayDate: today, positionSetAt: moved?.at.toISOString() ?? null, track: profile.track, reviewOnly: profile.mode === "REVIEW_ONLY",
    stage, meeting: { day: meetingDay, facesToRead }, status, plan, settings, trackChange, stageProgress, gami,
    tilawaEnabled, tilawaModelSize, faceRanges, lineMapForTilawa,
  };
}

const engineNum = (v: number, d: number) => (typeof v === "number" && v > 0 ? v : d);

/** عرض يوم الحافظ لمستخدمٍ مصادَق (يتحقّق أنّه حافظٌ ملتحق) — يُستدعى من مسار API. */
export async function hafizViewForUser(actorUserId: string, db: PrismaClient = prisma): Promise<HafizTodayView> {
  const student = await db.student.findUnique({ where: { userId: actorUserId }, select: { id: true } });
  if (!student) throw aerr("screenForHafiz");
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: student.id }, select: { studentId: true } });
  if (!profile) throw aerr("notEnrolledInMuddakir");
  return getHafizTodayView(student.id, db);
}

// ───────────── بيت الحافظ: يتفرّع على الطور (حفظ ⟵ الخطّة؛ تثبيت/دائم ⟵ الورد) §١٢ ─────────────

export interface WardTodayView {
  dayDate: string;
  phase: "TATHBIT" | "PERMANENT";
  degreeNo: number;
  dailyJuz: number;
  khatmaInDegree: number;
  cumulativeKhatmat: number;
  finishedLadder: boolean; // أنهى الدرجة العاشرة ⟵ جاهزٌ للختام (ت٦)
  status: string;
  wards: { fromJuz: number; toJuz: number; fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }[];
  reminderDay: string; // يوم اللقاء (تذكير)
}

/** بيت الحافظ: المرحلة الحفظيّة بحقولها المسطّحة (كما كانت) + طورٌ وورد؛ أو التثبيت بورده فقط. */
export type MuddakirHome =
  | (HafizTodayView & { phase: "MEMORIZE"; ward: null })
  | { phase: "TATHBIT" | "PERMANENT"; ward: WardTodayView; dayDate: string; status: string };

/** بيت الحافظ بحسب طوره. لا يُرسَل أيُّ شيءٍ خاصٍّ بالمشرف (المواضع المفاجئة) هنا (تعديل ٣). */
export async function hafizHomeForUser(actorUserId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<MuddakirHome> {
  const student = await db.student.findUnique({ where: { userId: actorUserId }, select: { id: true } });
  if (!student) throw aerr("screenForHafiz");
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: student.id }, select: { phase: true } });
  if (!profile) throw aerr("notEnrolledInMuddakir");
  const stopped = await hafizStop(db, student.id);
  if (stopped) throw aerr(stopped.error);
  if (await pendingPledge(db, student.id)) throw aerr("hafizPledgeDue");

  if (profile.phase === "MEMORIZE") {
    return { ...(await getHafizTodayView(student.id, db, now)), phase: "MEMORIZE", ward: null };
  }
  await deriveWard(db, student.id, now);
  const v = await getWardView(student.id, db, now);
  const programId = await muddakirProgramId(db);
  const meetingSetting = await getProgramSetting(programId, "meetingDay", db);
  const ward: WardTodayView = {
    dayDate: makkahDayDate(now),
    phase: v.phase === "PERMANENT" ? "PERMANENT" : "TATHBIT",
    degreeNo: v.degreeNo, dailyJuz: v.dailyJuz, khatmaInDegree: v.khatmaInDegree,
    cumulativeKhatmat: v.cumulativeKhatmat, finishedLadder: v.finishedLadder, status: v.status,
    wards: v.wards.map((w) => ({ fromJuz: w.fromJuz, toJuz: w.toJuz, fromSurah: w.bound.fromSurah, fromAyah: w.bound.fromAyah, toSurah: w.bound.toSurah, toAyah: w.bound.toAyah })),
    reminderDay: typeof meetingSetting === "string" ? meetingSetting : "WEDNESDAY",
  };
  return { phase: ward.phase, ward, dayDate: ward.dayDate, status: ward.status };
}
