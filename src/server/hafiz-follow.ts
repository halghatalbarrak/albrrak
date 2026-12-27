import type { PrismaClient, Role } from "@prisma/client";

import type { MasteryLevel } from "@/i18n/mastery";
import { MARK, PERIODS } from "@/lib/hafiz-follow";
import { masteryLimits, quranDayPoints, type MasteryLimits, type PointsValues } from "@/lib/points";
import { prisma } from "@/lib/prisma";
import { makkahDayDate, type QuranDayType } from "@/lib/muddakir";
import { aerr } from "./errors";
import { dayShift, isoOf } from "./muddakir-day";
import { listHafizForSupervisor, listMuddakirHafiz, type HafizRow } from "./muddakir-enrollment";
import { hafizDays, isDone, type HafizDay } from "./muddakir-history";
import { muddakirCaps } from "./muddakir-staff";
import { dailyInputs } from "./points-daily";
import { liveEntries } from "./points-ledger";
import { heardOf } from "./points-quran-day";
import { pointsValues } from "./points-values";
import { memorizedHizb } from "./quran-day-memorized";
import { quranDayRecords } from "./quran-day-record";

// «متابعة الحفّاظ» و«مسيرة الحافظ». قراءةٌ فقط، بحكم اليوم نفسه (hafizDays) فلا يخالف «تقرير الحافظ».
// مدير المنصّة ومدير مُدَّكِر يريان الكلّ، والمشرف حفّاظه وحدهم.

type Actor = { id: string; roles: Role[] };

export interface FollowHafiz {
  studentId: string; name: string; supervisorName: string | null; paused: boolean;
  /** آخر ستّة أشهر، حرفٌ لكلّ يوم، والأوّل اليوم (`@/lib/hafiz-follow`). */
  marks: string;
}
export interface HafizFollow { today: string; hafiz: FollowHafiz[] }

export interface HafizJourney {
  studentId: string; name: string; supervisorName: string | null; track: number; memorizing: boolean; paused: boolean;
  today: string; joined: string;
  /** من اليوم إلى يوم التحاقه. */
  marks: string;
  /** المراجعة بالترتيب نفسه: أتمّها، أو فاتته، أو لا مراجعة عليه أو لا يُحسب يومه. */
  review: string;
  /** يوم حفظ كلّ وجهٍ حفظه في البرنامج. */
  learned: string[];
  /** الأيّام القرآنيّة كلّها التي سُئل فيها، الأحدث أوّلاً، بلا ما اعتذر عنه. `level` null: لم يُسمَّع له أو لم يبلغ المقدار. */
  quranDays: { on: string; attended: boolean; juz: number; errors: number; level: MasteryLevel | null }[];
  limits: MasteryLimits;
  /** «تقرير الحافظ» الكامل للإدارة وحدها. */
  report: boolean;
}

async function visible(actor: Actor, db: PrismaClient): Promise<{ manage: boolean; rows: HafizRow[] }> {
  const { manage, supervise } = await muddakirCaps(db, actor);
  if (!manage && !supervise) throw aerr("notAuthorizedInMuddakir");
  return { manage, rows: manage ? await listMuddakirHafiz(db) : await listHafizForSupervisor(actor.id, db) };
}

const markOf = (s: HafizDay["status"]): string =>
  isDone(s) ? MARK.done : s === "SHORTFALL" ? MARK.partial : s === "UNRECORDED" ? MARK.none : s === "EXCUSED" ? MARK.excused : MARK.waiting;

/** حرفٌ لكلّ يومٍ من اليوم رجوعاً. ما ليس في الأيّام (قبل التحاقه، أو انقطاع قيده) «خارج». */
function strip(today: string, length: number, of: Map<string, string>): string {
  return Array.from({ length }, (_, i) => of.get(dayShift(today, -i)) ?? MARK.out).join("");
}

export async function getHafizFollow(actor: Actor, db: PrismaClient = prisma, now: Date = new Date()): Promise<HafizFollow> {
  const { rows } = await visible(actor, db);
  const today = makkahDayDate(now), span = PERIODS.six.days;
  return {
    today,
    hafiz: await Promise.all(rows.map(async (h) => {
      const days = await hafizDays(h.studentId, dayShift(today, 1 - span), db, now);
      return { studentId: h.studentId, name: h.name, supervisorName: h.supervisorName, paused: !!h.paused, marks: strip(today, span, new Map(days.map((d) => [d.date, markOf(d.status)]))) };
    })),
  };
}

const LEVEL: Record<string, MasteryLevel | undefined> = { EXCELLENT: "excellent", PASS: "pass", FAIL: "fail" };
type Heard = Pick<HafizJourney["quranDays"][number], "juz" | "errors" | "level">;

/** ما سُمّع له في كلّ يومٍ قرآنيّ ومستواه: كما قُيّد في كشف نقاطه، وما لم يُقيَّد فبالقاعدة نفسها. */
async function heardBy(db: PrismaClient, studentId: string, values: PointsValues): Promise<(dayId: string) => Heard> {
  const [events, entries] = await Promise.all([
    db.quranDayEvent.findMany({ where: { studentId }, orderBy: { seq: "asc" } }), liveEntries(db, { studentId, rule: "QURAN_DAY" }),
  ]);
  const entryOf = new Map(entries.map((e) => [e.ref, e]));
  // الأحزاب لا تُقرأ إلّا لتسميعٍ لم يُقيَّد.
  const loose = events.filter((e) => !entryOf.has(e.dayId)), memorized = loose.length ? await memorizedHizb(db, [studentId]) : null;
  return (dayId) => {
    const entry = entryOf.get(dayId), mine = loose.filter((e) => e.dayId === dayId);
    if (entry) { const { juz, errors } = entry.facts as { juz: number; errors: number }; return { juz, errors, level: LEVEL[entry.code] ?? null }; }
    if (!memorized || !mine.length) return { juz: 0, errors: 0, level: null };
    const { juz, errors } = heardOf(mine.map((e) => ({ ...e, type: e.type as QuranDayType })), memorized, studentId);
    return { juz, errors, level: LEVEL[quranDayPoints(juz, errors, values).code] ?? null };
  };
}

export async function getHafizJourney(actor: Actor, studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<HafizJourney> {
  const { manage, rows } = await visible(actor, db);
  const h = rows.find((x) => x.studentId === studentId);
  if (!h) throw aerr("notAuthorizedInMuddakir");
  const today = makkahDayDate(now), values = await pointsValues(db);
  const [days, inputs, faces, records, heard, profile, first] = await Promise.all([
    hafizDays(studentId, null, db, now), dailyInputs(db, studentId, now, null),
    db.muddakirFace.findMany({ where: { studentId, firstMemorizedOn: { not: null } }, select: { firstMemorizedOn: true } }),
    quranDayRecords([studentId], false, db), heardBy(db, studentId, values),
    db.muddakirProfile.findUniqueOrThrow({ where: { studentId }, select: { phase: true } }),
    db.enrollment.findFirst({ where: { studentId, program: { key: "MUDDAKIR" } }, orderBy: { startedAt: "asc" }, select: { startedAt: true } }),
  ]);
  const joined = first ? makkahDayDate(first.startedAt) : today;
  const length = Math.max(1, Math.round((Date.parse(today) - Date.parse(joined)) / 86_400_000) + 1);
  const review = inputs.map((d): [string, string] => {
    const counts = d.ward !== "EXCUSED" && d.ward !== "WAIT";
    const state = d.review === "WARD" ? (d.ward === "MISSED" ? "MISSED" : "DONE") : d.review;
    return [d.date, !counts || state === "NONE" ? MARK.out : state === "DONE" ? MARK.done : MARK.none];
  });
  return {
    studentId, name: h.name, supervisorName: h.supervisorName, track: h.track, memorizing: profile.phase === "MEMORIZE", paused: !!h.paused, today, joined,
    marks: strip(today, length, new Map(days.map((d) => [d.date, markOf(d.status)]))),
    review: strip(today, length, new Map(review)),
    learned: faces.map((f) => isoOf(f.firstMemorizedOn!)).filter((d) => d >= joined).sort().reverse(),
    quranDays: records.get(studentId)!.days.filter((d) => d.status !== "APOLOGISED").map((d) => ({ on: makkahDayDate(new Date(d.at)), attended: d.status === "ATTENDED", ...heard(d.dayId) })),
    limits: masteryLimits(values),
    report: manage,
  };
}
