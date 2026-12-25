import { MuddakirDayStatus, MuddakirPhase, ProgramKey, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayBounds, makkahDayDate } from "@/lib/muddakir";
import { computeDayStatus, dateVal, dayShift, isoOf } from "./muddakir-day";
import { wardHistory } from "./muddakir-ward";
import { suspendedDays } from "./quran-day-suspension";

// ═══════════════ أيّام الحافظ منذ التحاقه ═══════════════
// قراءةٌ فقط من الأحداث والأيّام المسجّلة، بحكم اليوم نفسه (§٥) وسبعة أيّامٍ في الأسبوع. يومٌ مضى بلا أيّ
// تسجيلٍ يُسمّى «بلا تسجيل» ولا يُخلط بيومٍ فُتح ولم يُتمّ.

type Db = PrismaClient | Prisma.TransactionClient;
export type HafizDayStatus = MuddakirDayStatus | "UNRECORDED";
export interface HafizDay { date: string; status: HafizDayStatus; phase: MuddakirPhase }

const DONE: readonly HafizDayStatus[] = [MuddakirDayStatus.COMPLETE, MuddakirDayStatus.MADE_UP];
const MISSED: readonly HafizDayStatus[] = [MuddakirDayStatus.SHORTFALL, "UNRECORDED"];
export const isDone = (s: HafizDayStatus): boolean => DONE.includes(s);
export const isMissed = (s: HafizDayStatus): boolean => MISSED.includes(s);

/** فترات قيده في المُدَّكِر بأيّام مكّة، الأقدم أوّلاً. `to` فارغةٌ ⟵ مستمرّ. */
export async function enrollmentSpans(db: Db, studentId: string): Promise<{ from: string; to: string | null }[]> {
  const rows = await db.enrollment.findMany({
    where: { studentId, program: { key: ProgramKey.MUDDAKIR } }, orderBy: { startedAt: "asc" }, select: { startedAt: true, endedAt: true },
  });
  return rows.map((e) => ({ from: makkahDayDate(e.startedAt), to: e.endedAt && makkahDayDate(e.endedAt) }));
}

/** أيّامه من `from` (أو من التحاقه إن كان بعده) إلى اليوم، الأقدم أوّلاً. أيّام انقطاع قيده لا تُعدّ. */
export async function hafizDays(studentId: string, from: string | null, db: Db = prisma, now: Date = new Date()): Promise<HafizDay[]> {
  const today = makkahDayDate(now);
  const spans = await enrollmentSpans(db, studentId);
  if (!spans.length) return [];
  const joined = spans[0].from;
  const start = from && from > joined ? from : joined;
  const range = { gte: dateVal(start), lte: dateVal(dayShift(today, 1)) };
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true } });
  const [rows, events, ward, suspended] = await Promise.all([
    db.muddakirDay.findMany({ where: { studentId, dayDate: range }, select: { dayDate: true, completedAt: true } }),
    db.muddakirEvent.findMany({ where: { studentId, dayDate: range, type: { in: ["EXCUSE", "MAKEUP_COMPLETE"] } }, orderBy: { occurredAt: "asc" }, select: { type: true, dayDate: true, occurredAt: true, payload: true } }),
    profile && profile.phase !== MuddakirPhase.MEMORIZE ? wardHistory(db, studentId, now) : [],
    suspendedDays(db, [studentId]),
  ]);
  const wardOf = new Map(ward.map((d) => [d.date, d]));
  const rowOf = new Map(rows.map((r) => [isoOf(r.dayDate), r]));
  const excused = new Set(events.filter((e) => e.type === "EXCUSE").map((e) => isoOf(e.dayDate)));
  const makeup = new Map<string, (typeof events)[number]>(); // أوّل قضاءٍ في كلّ يوم
  for (const e of events) if (e.type === "MAKEUP_COMPLETE" && !makeup.has(isoOf(e.dayDate))) makeup.set(isoOf(e.dayDate), e);

  const out: HafizDay[] = [];
  for (let date = start; date <= today; date = dayShift(date, 1)) {
    if (!spans.some((s) => s.from <= date && (!s.to || date <= s.to))) continue;
    const w = wardOf.get(date);
    if (w) { out.push(w); continue; }
    const next = dayShift(date, 1), made = makeup.get(next);
    const inWindow = made && (made.payload as { makeupForDate?: unknown } | null)?.makeupForDate === date
      && made.occurredAt >= makkahDayBounds(date).end && made.occurredAt < makkahDayBounds(next).end;
    const row = rowOf.get(date);
    const status = computeDayStatus({
      dayDate: date, completedAt: row?.completedAt ?? null, excused: excused.has(date) || suspended(studentId, date), isMakeup: makeup.has(date),
      madeUpOn: inWindow && !makeup.has(date) ? made.occurredAt : null, now,
    });
    const empty = status === MuddakirDayStatus.SHORTFALL && !row;
    if (empty && date === joined) continue; // التحق فيه ولم يبدأ: لا يُحسب عليه
    out.push({ date, status: empty ? "UNRECORDED" : status, phase: MuddakirPhase.MEMORIZE });
  }
  return out;
}
