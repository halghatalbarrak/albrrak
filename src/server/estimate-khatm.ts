/**
 * تاريخ الختمة المتوقّع لطالب مراقي — الحساب الواحد لكلّ مكانٍ يظهر فيه (الرئيسيّة، والموحّدة،
 * والإحصاءات، ووليّ الأمر، وصفحة الطالب). لا يُحسب في مكانٍ آخر.
 *
 *   ١. الموضع: أبعد ما بلغه الطالب (التسكين أو جلسات الحفظ).
 *   ٢. الوحدات المتبقّية: من موضعه إلى نهاية مساره، ثم من نهايته إلى نهاية الذي يليه، وهكذا. وحدات كلّ
 *      مسارٍ تبدأ من أوّل الحفظ، فلا يُعَدّ من المسار الأعلى إلا ما بعد نهاية الذي قبله.
 *   ٣. الانتظام: نسبة حضوره آخر ٨ أسابيع. أيّام الحلقة اللازمة = الوحدات ÷ الانتظام (وحدةٌ لكلّ يوم حضور).
 *   ٤. التاريخ: تُعَدّ أيّام الحلقة الفعليّة من الغد، بلا جمعةٍ وسبتٍ ولا إجازةٍ مُدخلة.
 *
 * حافظ المُدَّكِر (بلا مسار مراقي): أيّام الحفظ الباقية = أوجهه غير المحفوظة ÷ مساره، بترتيب اتجاهه (الحصّة لا
 * تجمع مرحلتين متباعدتين)، ÷ انتظامه: أيّامه المُتمّة آخر ٨ أسابيع. والبرنامج كلّ الأيّام بلا إجازة.
 *
 * أقلّ من ١٠ أيّامٍ مرصودة، أو بلا أيّ حضور ⟵ INSUFFICIENT_DATA بلا تخمين.
 */
import { AttendanceStatus, MuddakirDayStatus, MuddakirFaceState, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addCircleDays } from "@/lib/circle-days";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { maraqiKey } from "@/lib/maraqi-order";
import { dayPortion, remainingFaces } from "@/lib/muddakir";
import { listAnnualHolidays } from "./annual-holidays";
import { latestPositionChanges, loadPathStages } from "./muddakir-order";
import { suspendedDays } from "./quran-day-suspension";
import { classCalendar } from "./class-days";

export type KhatmResult =
  | {
      kind: "DATE";
      date: string; // يوم مكّة YYYY-MM-DD
      remainingUnits: number;
      regularityPct: number;
      /** آخر يومٍ في الإجازات المُدخلة من اليوم فصاعداً. null = لا إجازة مُدخلة، فلم تُحسب. */
      holidaysThrough: string | null;
    }
  | { kind: "INSUFFICIENT_DATA" }
  | { kind: "NO_TRACK" }
  | { kind: "COMPLETE" };

const PRESENT_STATUSES: AttendanceStatus[] = [
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.LEFT_EARLY,
];

const WINDOW_DAYS = 56;
const MIN_SESSIONS_THRESHOLD = 10; // ٢ أسبوع × ٥ أيام

export async function estimateKhatmDate(studentId: string, now: Date = new Date(), db: PrismaClient = prisma): Promise<KhatmResult> {
  return (await estimateKhatmDates([studentId], now, db)).get(studentId)!;
}

/** لمجموعة طلاب باستعلاماتٍ ثابتة العدد. */
export async function estimateKhatmDates(studentIds: string[], now: Date = new Date(), db: PrismaClient = prisma): Promise<Map<string, KhatmResult>> {
  const today = makkahDayDate(now);
  const mine = { studentId: { in: studentIds } };
  const calendar = await classCalendar(db, now);
  const [assignments, tracks, sessions, placements, attendance, holidays] = await Promise.all([
    db.trackAssignment.findMany({
      where: { ...mine, endedAt: null }, orderBy: { startedAt: "asc" },
      select: { studentId: true, track: { select: { programId: true, ordinal: true } } },
    }),
    db.track.findMany({ where: { isActive: true }, orderBy: { ordinal: "asc" }, select: { id: true, programId: true, ordinal: true } }),
    db.dailySession.findMany({ where: { ...mine, hifzToSurah: { not: null } }, select: { studentId: true, hifzToSurah: true, hifzToAyah: true } }),
    db.maraqiPlacement.findMany({ where: { ...mine, reachedSurah: { not: null } }, select: { studentId: true, reachedSurah: true, reachedAyah: true } }),
    db.attendance.groupBy({
      by: ["studentId", "status"], _count: { _all: true },
      where: { ...mine, date: calendar.dates({ gte: new Date(`${addDays(today, -WINDOW_DAYS)}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) }) },
    }),
    listAnnualHolidays(db),
  ]);

  const units = await db.trackUnit.findMany({
    where: { trackId: { in: tracks.map((t) => t.id) } },
    select: { trackId: true, startSurah: true, startAyah: true, endSurah: true, endAyah: true },
  });
  const unitsOf = new Map<string, { starts: number[]; end: number }>();
  for (const u of units) {
    const t = unitsOf.get(u.trackId) ?? { starts: [], end: 0 };
    t.starts.push(maraqiKey(u.startSurah, u.startAyah));
    t.end = Math.max(t.end, maraqiKey(u.endSurah, u.endAyah));
    unitsOf.set(u.trackId, t);
  }

  const trackOf = new Map(assignments.map((a) => [a.studentId, a.track])); // الأحدث يغلب
  const reached = new Map<string, number>();
  const reach = (id: string, surah: number, ayah: number | null) =>
    reached.set(id, Math.max(reached.get(id) ?? 0, maraqiKey(surah, ayah ?? 1)));
  for (const s of sessions) reach(s.studentId, s.hifzToSurah!, s.hifzToAyah);
  for (const p of placements) reach(p.studentId, p.reachedSurah!, p.reachedAyah);

  const upcoming = holidays.filter((h) => h.endsOn >= today);
  const holidaysThrough = upcoming.reduce<string | null>((a, h) => (a && a > h.endsOn ? a : h.endsOn), null);

  const estimate = (id: string): KhatmResult => {
    const track = trackOf.get(id);
    if (!track) return { kind: "NO_TRACK" };
    const program = tracks.filter((t) => t.programId === track.programId && unitsOf.has(t.id));
    const khatmEnd = Math.max(0, ...program.slice(-1).map((t) => unitsOf.get(t.id)!.end));
    let at = reached.get(id) ?? -1;
    if (khatmEnd > 0 && at >= khatmEnd) return { kind: "COMPLETE" };

    let remainingUnits = 0;
    for (const t of program) {
      if (t.ordinal < track.ordinal) continue;
      const { starts, end } = unitsOf.get(t.id)!;
      remainingUnits += starts.filter((k) => k > at).length;
      at = Math.max(at, end);
    }
    if (remainingUnits === 0) return { kind: khatmEnd > 0 ? "COMPLETE" : "INSUFFICIENT_DATA" };

    const rows = attendance.filter((a) => a.studentId === id);
    const count = (xs: typeof rows) => xs.reduce((n, a) => n + a._count._all, 0);
    const total = count(rows), present = count(rows.filter((a) => PRESENT_STATUSES.includes(a.status)));
    if (total < MIN_SESSIONS_THRESHOLD || present === 0) return { kind: "INSUFFICIENT_DATA" };

    return {
      kind: "DATE",
      date: addCircleDays(today, Math.ceil((remainingUnits * total) / present), upcoming),
      remainingUnits,
      regularityPct: Math.round((present / total) * 100),
      holidaysThrough,
    };
  };
  const hafiz = await estimateHafiz(studentIds.filter((id) => !trackOf.has(id)), today, db);
  return new Map(studentIds.map((id) => [id, hafiz.get(id) ?? estimate(id)]));
}

/** ختمة حافظ المُدَّكِر — لمن له ملفٌّ فيه وحده. */
async function estimateHafiz(ids: string[], today: string, db: PrismaClient): Promise<Map<string, KhatmResult>> {
  const profiles = ids.length ? await db.muddakirProfile.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, track: true, phase: true, mode: true, fromNas: true } }) : [];
  if (!profiles.length) return new Map();
  const mine = { studentId: { in: profiles.map((p) => p.studentId) } };
  const [done, days] = await Promise.all([
    db.muddakirFace.findMany({ where: { ...mine, state: { not: MuddakirFaceState.NEW } }, select: { studentId: true, page: true } }),
    db.muddakirDay.findMany({ where: { ...mine, dayDate: { gte: new Date(`${addDays(today, -WINDOW_DAYS)}T00:00:00Z`), lt: new Date(`${today}T00:00:00Z`) } }, select: { studentId: true, dayDate: true, status: true } }),
  ]);
  const [bounds, moved, suspended] = await Promise.all([loadPathStages(db).catch(() => []), latestPositionChanges(db, profiles.map((p) => p.studentId)), suspendedDays(db, profiles.map((p) => p.studentId))]);

  const one = (p: (typeof profiles)[number]): KhatmResult => {
    if (p.phase !== "MEMORIZE") return { kind: "COMPLETE" };
    if (!bounds.length) return { kind: "INSUFFICIENT_DATA" };
    const known = new Set(done.filter((f) => f.studentId === p.studentId).map((f) => f.page));
    const left = remainingFaces(bounds, p.fromNas, known, moved.get(p.studentId)?.start ?? null);
    if (!left.length) return { kind: "COMPLETE" };
    let need = 0;
    for (let i = 0; i < left.length; need++) i += dayPortion(left, p.track, i).length;

    const rows = days.filter((d) => d.studentId === p.studentId);
    if (!rows.length || p.mode !== "ACTIVE") return { kind: "INSUFFICIENT_DATA" };
    const first = Math.min(...rows.map((d) => d.dayDate.getTime()));
    const isKept = (d: { status: MuddakirDayStatus }) => d.status === MuddakirDayStatus.COMPLETE || d.status === MuddakirDayStatus.MADE_UP;
    const kept = rows.filter(isKept).length;
    // الأيّام منذ أوّل يومٍ له في النافذة، سوى أيّام العذر والإيقاف. واليوم الذي لا صفّ له لم يُتمّ.
    const statusOf = new Map(rows.map((d) => [d.dayDate.toISOString().slice(0, 10), d]));
    let total = 0;
    for (let d = new Date(first).toISOString().slice(0, 10); d < today; d = addDays(d, 1)) {
      const row = statusOf.get(d);
      if (row?.status === MuddakirDayStatus.EXCUSED || (suspended(p.studentId, d) && !(row && isKept(row)))) continue;
      total++;
    }
    if (total < MIN_SESSIONS_THRESHOLD || kept === 0) return { kind: "INSUFFICIENT_DATA" };
    const date = addDays(today, Math.ceil((need * total) / kept));
    return { kind: "DATE", date, remainingUnits: left.length, regularityPct: Math.round((kept / total) * 100), holidaysThrough: date }; // لا إجازات تُستثنى
  };
  return new Map(profiles.map((p) => [p.studentId, one(p)]));
}
