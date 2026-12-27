import { AutoEventType, MuddakirDayStatus, MuddakirFaceState, MuddakirPhase, type Prisma, type PrismaClient } from "@prisma/client";

import { dailyPoints, type DailyInput, type PointEntryDraft } from "@/lib/points";
import { makkahDayDate, reviewSliceForDay } from "@/lib/muddakir";
import { dateVal, dayShift, isoOf } from "./muddakir-day";
import { hafizDays } from "./muddakir-history";
import { liveEntries, lockStudentRow, reconcilePoints } from "./points-ledger";
import { pointsStart, pointsValues } from "./points-values";

// نقاط الالتزام اليوميّ (MUDDAKIR_RULES §٧): تُحسب من الأيّام كلّها منذ بدأ النظام، ولا يُقيَّد منها إلّا ما في
// أسبوعٍ أكّده المشرف. واليوم الذي لم يُحسم حين التأكيد يُقيَّد حين يُحسم.

type Db = PrismaClient | Prisma.TransactionClient;
const DAILY = ["WARD", "REVIEW", "STREAK"];
/** ما قبل هذا من الأسابيع المؤكَّدة ثابتٌ لا يُعاد حسابه. */
const OPEN_WEEKS_DAYS = 20;

/** أيّامه كما تُحسب لها النقاط. `from`: من يومٍ غير بدء النقاط، وnull من التحاقه. */
export async function dailyInputs(db: Db, studentId: string, now: Date, from?: string | null): Promise<DailyInput[]> {
  const today = makkahDayDate(now), start = from === undefined ? await pointsStart(db) : from;
  const [days, rows, faces, profile] = await Promise.all([
    hafizDays(studentId, start, db, now),
    db.muddakirDay.findMany({ where: { studentId }, select: { dayDate: true, completedAt: true, reviewDone: true } }),
    db.muddakirFace.findMany({ where: { studentId, state: MuddakirFaceState.IN_REVIEW }, select: { page: true, reviewEnteredOn: true } }),
    db.muddakirProfile.findUnique({ where: { studentId }, select: { reviewCycleDays: true } }),
  ]);
  const rowOf = new Map(rows.map((r) => [isoOf(r.dayDate), r]));
  return days.map(({ date, status, phase }): DailyInput => {
    const row = rowOf.get(date);
    const memorize = phase === MuddakirPhase.MEMORIZE;
    // «مقضيّ» على يومٍ أتمّه في وقته: قضى فيه أمسه، فهو نفسه تامّ.
    const ward = status === MuddakirDayStatus.EXCUSED ? "EXCUSED"
      : status === MuddakirDayStatus.COMPLETE || (status === MuddakirDayStatus.MADE_UP && memorize && row?.completedAt) ? "DONE"
      : status === MuddakirDayStatus.MADE_UP ? "MADE_UP"
      : status === MuddakirDayStatus.OPEN || status === MuddakirDayStatus.PENDING_MAKEUP ? "WAIT" : "MISSED";
    if (!memorize) return { date, ward, review: "WARD" };
    const due = faces.filter((f) => !f.reviewEnteredOn || isoOf(f.reviewEnteredOn) < date);
    const review = row?.reviewDone ? "DONE" : reviewSliceForDay(due, Math.max(1, profile?.reviewCycleDays ?? 7), date).length ? "MISSED" : "NONE";
    // أتمّ ورد اليوم الجاري ولم يراجع بعد: قد يراجع قبل منتصف الليل.
    return { date, ward: date === today && review === "MISSED" && ward === "DONE" ? "WAIT" : ward, review };
  });
}

/** ما يستحقّه من سردٍ اجتازه، ولم يُمنح بالنظام السابق. */
async function recitations(db: Db, studentId: string, start: string | null, bonus: number): Promise<PointEntryDraft[]> {
  const [rows, old] = await Promise.all([
    db.muddakirRecitation.findMany({ where: { studentId, passed: true, isLegacy: false, ...(start ? { recitedOn: { gte: dateVal(start) } } : {}) }, orderBy: { recitedOn: "asc" } }),
    db.autoGrant.findMany({ where: { studentId, eventType: AutoEventType.MUDDAKIR_STAGE_COMPLETE, reversedAt: null }, select: { sourceRef: true } }),
  ]);
  return rows.filter((r) => !old.some((g) => g.sourceRef.endsWith(`:recite:${r.id}`)))
    .map((r) => ({ rule: "RECITATION", ref: r.id, day: isoOf(r.recitedOn), code: r.kind === "STAGE" ? "PASSED" : "FINAL", amount: bonus, facts: { stage: r.stage } }));
}

export interface DailyLedger { wanted: PointEntryDraft[]; streak: number; /** أيّام الأسابيع المؤكَّدة. */ confirmed: (day: string) => boolean }

/** كلّ ما استحقّه من التزامه، أُكّد أو لم يُؤكَّد. */
export async function dailyLedger(db: Db, studentId: string, now: Date): Promise<DailyLedger> {
  const [v, start, inputs, weeks, old] = await Promise.all([
    pointsValues(db), pointsStart(db), dailyInputs(db, studentId, now),
    db.muddakirWeek.findMany({ where: { studentId, regularityConfirmedAt: { not: null } }, select: { weekStart: true } }),
    db.autoGrant.findMany({ where: { studentId, eventType: { in: [AutoEventType.MUDDAKIR_DAY_COMPLETE, AutoEventType.MUDDAKIR_SHORTFALL] }, reversedAt: null }, select: { sourceRef: true } }),
  ]);
  const { entries, streak } = dailyPoints(inputs, v);
  const paid = new Set(old.map((g) => g.sourceRef.slice(-10))); // يومٌ مُنح بالنظام السابق لا يُمنح ثانيةً
  const starts = weeks.map((w) => isoOf(w.weekStart));
  return {
    wanted: [...entries.filter((e) => !paid.has(e.day)), ...(await recitations(db, studentId, start, v.recitation))], streak,
    confirmed: (day) => starts.some((s) => s <= day && day <= dayShift(s, 6)),
  };
}

/** يقيّد ما حُسم من الأسابيع المؤكَّدة القريبة. */
export async function settleDaily(tx: Prisma.TransactionClient, studentId: string, now: Date, actorId: string | null = null): Promise<void> {
  await lockStudentRow(tx, studentId);
  const { wanted, confirmed } = await dailyLedger(tx, studentId, now);
  const since = dayShift(makkahDayDate(now), -OPEN_WEEKS_DAYS);
  const due = wanted.filter((e) => e.day >= since && confirmed(e.day)).sort((a, b) => a.day.localeCompare(b.day));
  const live = await liveEntries(tx, { studentId, rule: { in: [...DAILY, "RECITATION"] }, day: { gte: dateVal(since) } });
  await reconcilePoints(tx, studentId, live.filter((r) => confirmed(isoOf(r.day))), due, actorId);
}

/** يعكس نقاط أسبوعٍ فُكّ تأكيده. */
export async function reverseDailyWeek(tx: Prisma.TransactionClient, studentId: string, weekStart: string, actorId: string): Promise<number> {
  const rows = await liveEntries(tx, { studentId, rule: { in: [...DAILY, "RECITATION"] }, day: { gte: dateVal(weekStart), lte: dateVal(dayShift(weekStart, 6)) } });
  await reconcilePoints(tx, studentId, rows, [], actorId);
  return rows.filter((r) => r.amount).length;
}
