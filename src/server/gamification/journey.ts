import { BadgeConditionKind, ProgramKey, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/muddakir";
import { getBalance, getStudentLedger } from "@/server/economy";
import { serverDataText, serverLocale, serverText } from "@/i18n/server";
import { listBadgeDefinitions, listStudentBadges, type EarnedBadge } from "./badges";
import { evaluateBadges } from "./evaluator";
import { roadmapsForStudent, type Roadmap } from "./roadmap";
import { studentDayMarks } from "./day-marks";
import { computeStreak, type StreakResult } from "./streak";
import { buildMotivations, type Motivation } from "./motivation";
import { activeTemplatesMap } from "./admin";
import { journeyToday, programMaps, type JourneyToday, type ProgramMap } from "./map";
import { getQaidahPosition } from "../qaidah-session";

// ═══════════════ تجميع صفحة رحلة الطالب (ل٥، §٦) ═══════════════
//
// يُقيّم الأوسمة بكسلٍ عند العرض (idempotent)، ثمّ يجمع: السلسلة، النقاط (الحصاد القائم)، خرائط
// البرامج، الأوسمة (المكتسبة والقادمة)، ورسائل التحفيز. null إن لم يكن صاحب الحساب طالباً.

/** `progress` لما يُقاس بالأيّام وحده. */
export interface UpcomingBadge { code: string; kind: BadgeConditionKind; progress: { done: number; total: number } | null; nameAr: string; descAr: string; emoji: string | null; category: string }
export interface JourneyView {
  name: string;
  /** أنجز شيئاً في رحلته؟ وإلّا فالترحيب وأوّل محطّة. */
  started: boolean;
  maps: ProgramMap[];
  /** برامج أتمّها قبل برنامجه الحاليّ. */
  finished: ProgramKey[];
  next: UpcomingBadge | null;
  today: JourneyToday;
  streak: { current: number; longest: number };
  points: { balance: number; week: number; last: { itemName: string; amount: number; at: string } | null };
  roadmaps: Roadmap[];
  badges: { earned: EarnedBadge[]; upcoming: UpcomingBadge[] };
  motivations: Motivation[];
  justAwarded: string[]; // رموز الأوسمة الممنوحة في هذا العرض (لحظة الاحتفاء)
}

/** ملخّصٌ خفيفٌ للتلعيب (للـPWA في المدّكر): يدخل ردّ /today فيُخزَّن ويظهر بلا إنترنت. */
export interface GamiSummary { streakCurrent: number; streakLongest: number; badgeCount: number; latestBadge: { nameAr: string; emoji: string | null; kind?: string } | null }
export async function gamiSummary(studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<GamiSummary> {
  const [streak, earned] = await Promise.all([
    computeStreak(await studentDayMarks(studentId, db, now)),
    listStudentBadges(studentId, db),
  ]);
  return { streakCurrent: streak.current, streakLongest: streak.longest, badgeCount: earned.length, latestBadge: earned[0] ? { nameAr: earned[0].nameAr, emoji: earned[0].emoji, kind: earned[0].kind } : null };
}

export async function getMyJourney(userId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyView | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { student: { select: { id: true } } } });
  const studentId = user?.student?.id;
  if (!studentId) return null;

  const justAwarded = await evaluateBadges(db, studentId, now); // منحٌ كسولٌ idempotent
  return journeyOf(studentId, db, now, justAwarded);
}

/** أوسمةٌ لا ينالها إلّا حافظ المُدَّكِر (evaluator)، فلا تُعرض قادمةً لغيره. */
const HAFIZ_ONLY: BadgeConditionKind[] = [
  BadgeConditionKind.TRACK_OR_DEGREE_COMPLETE, BadgeConditionKind.HIFZ_KHATM, BadgeConditionKind.TATHBIT_CERTIFICATE,
  BadgeConditionKind.WEEK_NO_ERROR, BadgeConditionKind.STAGE_RECITATION_NO_ERROR, BadgeConditionKind.FACES_HEARD_NO_ERROR,
];

function badgeProgress(kind: BadgeConditionKind, threshold: number | null, streak: StreakResult): UpcomingBadge["progress"] {
  if (kind === BadgeConditionKind.STREAK_DAYS && threshold) return { done: Math.min(streak.current, threshold), total: threshold };
  if (kind === BadgeConditionKind.FIRST_DAY) return { done: Math.min(streak.longest, 1), total: 1 };
  return kind === BadgeConditionKind.FIRST_WEEK_COMPLETE ? { done: Math.min(streak.longest, 7), total: 7 } : null;
}

/** رحلة الطالب كما هي الآن، قراءةً بلا منح. */
export async function journeyOf(studentId: string, db: PrismaClient = prisma, now: Date = new Date(), justAwarded: string[] = []): Promise<JourneyView> {
  const today = makkahDayDate(now);
  const marks = await studentDayMarks(studentId, db, now);
  const streak = computeStreak(marks);
  const doneToday = marks.find((m) => m.date === today)?.status === "COMPLETE";

  // النقاط: الرصيد، ونقاط الأسبوع، وآخر ما كُسب (من الحصاد القائم).
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [balance, ledger, weekAgg] = await Promise.all([
    getBalance(studentId, db),
    getStudentLedger(studentId, db, 1),
    db.pointTransaction.aggregate({ where: { studentId, createdAt: { gte: weekAgo } }, _sum: { amount: true } }),
  ]);
  const lastTx = ledger.transactions[0];
  const points = {
    balance,
    week: weekAgg._sum.amount ?? 0,
    last: lastTx ? { itemName: lastTx.itemName, amount: lastTx.amount, at: lastTx.createdAt.toISOString() } : null,
  };

  // الخرائط (+ WEEKLY قيد الإعداد إن كان ملتحقاً به).
  const roadmaps = await roadmapsForStudent(studentId, db);
  const student = await db.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { user: { select: { nameAsInId: true } }, enrollments: { where: { endedAt: null }, orderBy: { startedAt: "desc" }, select: { program: { select: { key: true } } } } },
  });
  const programs = [...new Set(student.enrollments.flatMap((e) => (e.program ? [e.program.key] : [])))];
  const hafiz = programs.includes(ProgramKey.MUDDAKIR) || roadmaps.some((r) => r.programKey === ProgramKey.MUDDAKIR);
  if (programs.includes(ProgramKey.WEEKLY)) roadmaps.push({ programKey: ProgramKey.WEEKLY, stations: [{ key: "soon", label: (await serverText("gamification"))("comingSoon"), state: "CURRENT" }], currentKey: "soon" });

  // الأوسمة: المكتسبة + القادمة (المفعّلة غير المكتسبة).
  const earned = await listStudentBadges(studentId, db);
  const earnedCodes = new Set(earned.map((b) => b.code));
  const defs = await listBadgeDefinitions(db, { activeOnly: true });
  const upcoming: UpcomingBadge[] = defs
    .filter((d) => !earnedCodes.has(d.code) && (hafiz || !HAFIZ_ONLY.includes(d.kind)))
    .map((d) => ({ code: d.code, kind: d.kind, progress: badgeProgress(d.kind, d.threshold, streak), nameAr: d.nameAr, descAr: d.descAr, emoji: d.emoji, category: d.category }));

  const [maps, day, qaidah] = await Promise.all([
    programMaps(studentId, programs, roadmaps, db),
    journeyToday(studentId, programs, db, now),
    programs.includes(ProgramKey.QAIDAH_MADANIYYAH) ? null : getQaidahPosition(studentId, db),
  ]);

  // رسائل التحفيز: أقرب وسام سلسلةٍ قادم + تقدّم المحطّة الحاليّة لأبرز برنامج.
  const td = await serverDataText();
  const streakDefs = defs
    .filter((d) => d.kind === BadgeConditionKind.STREAK_DAYS && d.threshold != null && d.threshold > streak.current && !earnedCodes.has(d.code))
    .sort((a, b) => (a.threshold! - b.threshold!));
  const nearestBadge = streakDefs.length ? { remaining: streakDefs[0].threshold! - streak.current, nameAr: td(streakDefs[0].nameAr) } : null;
  const curStation = roadmaps.flatMap((r) => r.stations).find((s) => s.state === "CURRENT" && s.progress);
  const currentStation = curStation?.progress ? { done: curStation.progress.done, total: curStation.progress.total, label: td(curStation.label) } : null;
  const templates = await activeTemplatesMap(db);
  for (const k of Object.keys(templates) as (keyof typeof templates)[]) templates[k] = td(templates[k]);
  const motivations = buildMotivations({ streakCurrent: streak.current, doneToday: doneToday || (programs.length > 0 && !day.tasks.length), // يومٌ بلا مهمّة لا تنبيه فيه
    nearestBadge, currentStation }, templates, await serverLocale());

  const left = (b: UpcomingBadge) => (b.progress ? b.progress.total - b.progress.done : Infinity);
  const next = upcoming.reduce<UpcomingBadge | null>((best, b) => (!best || left(b) < left(best) ? b : best), null);
  const started = streak.longest > 0 || earned.length > 0 || maps.some((m) => m.stations.some((s) => s.state === "DONE" || !!s.progress?.done));

  return { name: student.user.nameAsInId, started, maps, finished: qaidah?.graduated ? [ProgramKey.QAIDAH_MADANIYYAH] : [], next, today: day, streak, points, roadmaps, badges: { earned, upcoming }, motivations, justAwarded };
}
