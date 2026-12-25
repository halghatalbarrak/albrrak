import { AttendanceStatus, Role, type PrismaClient } from "@prisma/client";

import { addDays, hijriMonthDays } from "@/lib/hijri-month";
import { makkahDayBounds, makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { classCalendar } from "./class-days";
import { aerr } from "./errors";
import { POINTS_ITEM_PREFIX } from "./points-ledger";

// «واقع النقاط»: ما يجمعه الطلاب فعلاً. قراءةٌ فقط، للإدارة وحدها، ولا يُكتب فيه شيءٌ ولا يُسجَّل.
//
//   • النقاط الممنوحة = حركات البنود وحدها: بلا صرف البيدر وحجزه وردّه، وبلا ما عُكس وقيدِ عكسه.
//   • يوم المنح الآليّ يومُ حدثه (اليوم المرصود)، والمنح اليدويّ يومُ منحه بتوقيت مكّة.
//   • «يوم الطالب» يومُ حلقةٍ حضره أو نال فيه نقاطاً، ومن حضر بلا نقاط فيومه صفر.
//   • ما لم يُصرف: الأقدم يُصرف أوّلاً، فالباقي من كلّ شهرٍ هو ما لا يزال في الأرصدة.

export const TARGET = 22;
const TOP = 10;
const SYSTEM = "system-";
const REVERSAL_NOTE = /^عكس (تلقائيّ|تأكيد)/; // قيدا العكس: economy.ts وmuddakir-supervisor.ts
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface DayStats { days: number; average: number; median: number; best: number; /** كم طالباً بلغ الهدف في يوم */ reachedStudents: number; /** وكم مرّة */ reachedTimes: number }
export interface PointsReality {
  target: number;
  all: DayStats;
  recent: DayStats;
  top: { name: string; balance: number; since: string | null }[];
  /** الأحدث أوّلاً؛ from = أوّل يومٍ في الشهر الهجريّ */
  months: { from: string; granted: number; left: number }[];
  items: { name: string; value: number; active: boolean; times: number }[];
}

function stats(rows: { studentId: string; points: number }[]): DayStats {
  if (!rows.length) return { days: 0, average: 0, median: 0, best: 0, reachedStudents: 0, reachedTimes: 0 };
  const p = rows.map((r) => r.points).sort((a, b) => a - b), mid = p.length >> 1;
  const reached = rows.filter((r) => r.points >= TARGET);
  return {
    days: p.length, average: Math.round((p.reduce((a, b) => a + b, 0) / p.length) * 10) / 10,
    median: p.length % 2 ? p[mid]! : (p[mid - 1]! + p[mid]!) / 2, best: p.at(-1)!,
    reachedStudents: new Set(reached.map((r) => r.studentId)).size, reachedTimes: reached.length,
  };
}

export async function getPointsReality(actorId: string, now: Date = new Date(), db: PrismaClient = prisma): Promise<PointsReality> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor?.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) throw aerr("economyManageAdminsOnly");
  const today = makkahDayDate(now), since = addDays(today, -29);

  const [txns, auto, items, calendar, undone] = await Promise.all([
    db.pointTransaction.findMany({ select: { id: true, studentId: true, pointItemId: true, amount: true, createdAt: true, note: true }, orderBy: { createdAt: "asc" } }),
    db.autoGrant.findMany({ select: { pointTransactionId: true, sourceRef: true, reversedAt: true } }),
    db.pointItem.findMany({ where: { deletedAt: null, id: { not: { startsWith: SYSTEM } } }, select: { id: true, nameAr: true, value: true, active: true } }),
    classCalendar(db, now),
    db.pointEntry.findMany({ where: { reversalId: { not: null } }, select: { transactionId: true, reversalId: true } }),
  ]);
  const reversed = new Set(undone.flatMap((e) => [e.transactionId, e.reversalId]));
  const system = (id: string) => id.startsWith(SYSTEM) && !id.startsWith(POINTS_ITEM_PREFIX);
  const autoOf = new Map(auto.map((a) => [a.pointTransactionId, a]));
  const balance = new Map<string, number>();
  for (const x of txns) balance.set(x.studentId, (balance.get(x.studentId) ?? 0) + x.amount);

  const grants = txns.filter((x) => !system(x.pointItemId) && !reversed.has(x.id) && !(x.note && REVERSAL_NOTE.test(x.note)) && !autoOf.get(x.id)?.reversedAt).map((x) => {
    const ref = autoOf.get(x.id)?.sourceRef;
    return { ...x, day: ref && ISO_DAY.test(ref) ? ref : makkahDayDate(x.createdAt) };
  });

  // أيّام الطلاب: الحضور يفتح اليوم بصفر، ثمّ يُجمع ما نال فيه.
  const present = await db.attendance.findMany({
    where: { status: { in: [AttendanceStatus.PRESENT, AttendanceStatus.LATE] }, date: calendar.dates({ lte: new Date(`${today}T00:00:00Z`) }) },
    select: { studentId: true, date: true },
  });
  const days = new Map<string, { studentId: string; day: string; points: number }>();
  const dayOf = (studentId: string, day: string) => {
    const k = `${studentId}:${day}`;
    if (!days.has(k)) days.set(k, { studentId, day, points: 0 });
    return days.get(k)!;
  };
  // قبل أوّل نقطةٍ مُنحت لم يكن للنقاط واقعٌ يُقاس.
  const started = grants.reduce<string | null>((a, g) => (a && a <= g.day ? a : g.day), null);
  for (const a of present) { const d = a.date.toISOString().slice(0, 10); if (started && d >= started) dayOf(a.studentId, d); }
  for (const g of grants) if (calendar.isClassDay(g.day)) dayOf(g.studentId, g.day).points += g.amount;
  const rows = [...days.values()];

  // الشهر الهجريّ لكلّ منحٍ موجب، والأقدم يُصرف أوّلاً.
  const monthOf = new Map<string, string>();
  const month = (day: string) => {
    if (!monthOf.has(day)) { const m = hijriMonthDays(day); for (const d of m) monthOf.set(d, m[0]!); }
    return monthOf.get(day)!;
  };
  const earned = new Map<string, { day: string; amount: number }[]>();
  for (const g of grants) if (g.amount > 0) earned.set(g.studentId, [...(earned.get(g.studentId) ?? []), g]);
  const months = new Map<string, { from: string; granted: number; left: number }>();
  for (const [studentId, list] of earned) {
    list.sort((a, b) => a.day.localeCompare(b.day));
    let left = Math.max(0, balance.get(studentId) ?? 0);
    for (const g of list.reverse()) {
      const from = month(g.day), row = months.get(from) ?? { from, granted: 0, left: 0 };
      const kept = Math.min(left, g.amount);
      left -= kept; row.granted += g.amount; row.left += kept;
      months.set(from, row);
    }
  }

  const names = await db.student.findMany({ where: { deletedAt: null, id: { in: [...balance.keys()] } }, select: { id: true, user: { select: { nameAsInId: true } } } });
  const top = names.map((s) => ({ name: s.user.nameAsInId, balance: balance.get(s.id)!, since: earned.get(s.id)?.map((g) => g.day).sort()[0] ?? null }))
    .filter((x) => x.balance > 0).sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, "ar")).slice(0, TOP);

  const from = makkahDayBounds(since).start, times = new Map<string, number>();
  for (const g of grants) if (g.createdAt >= from) times.set(g.pointItemId, (times.get(g.pointItemId) ?? 0) + 1);

  return {
    target: TARGET, all: stats(rows), recent: stats(rows.filter((r) => r.day >= since)), top,
    months: [...months.values()].sort((a, b) => b.from.localeCompare(a.from)),
    items: items.map((i) => ({ name: i.nameAr, value: i.value, active: i.active, times: times.get(i.id) ?? 0 })).sort((a, b) => b.times - a.times || a.name.localeCompare(b.name, "ar")),
  };
}
