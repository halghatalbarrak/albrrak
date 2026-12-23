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
 * أقلّ من ١٠ أيّامٍ مرصودة، أو بلا أيّ حضور ⟵ INSUFFICIENT_DATA بلا تخمين.
 */
import { AttendanceStatus, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addCircleDays } from "@/lib/circle-days";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { maraqiKey } from "@/lib/maraqi-order";
import { listAnnualHolidays } from "./annual-holidays";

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

/** IDOR: يتحقّق أنّ ولي الأمر مرتبطٌ بالطالب — يستعمله كلٌّ من الختمة وملخّص الابن. */
export async function assertGuardianOwnsStudent(
  guardianId: string,
  studentId: string,
  db: PrismaClient = prisma,
): Promise<void> {
  const link = await db.guardianLink.findFirst({
    where: { guardianId, studentId, status: { not: "UNLINKED" } },
    select: { id: true },
  });
  if (!link) throw Object.assign(new Error("FORBIDDEN"), { status: 403 });
}

export async function estimateKhatmDate(studentId: string, now: Date = new Date(), db: PrismaClient = prisma): Promise<KhatmResult> {
  return (await estimateKhatmDates([studentId], now, db)).get(studentId)!;
}

/** لمجموعة طلاب باستعلاماتٍ ثابتة العدد. */
export async function estimateKhatmDates(studentIds: string[], now: Date = new Date(), db: PrismaClient = prisma): Promise<Map<string, KhatmResult>> {
  const today = makkahDayDate(now);
  const mine = { studentId: { in: studentIds } };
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
      where: { ...mine, date: { gte: new Date(`${addDays(today, -WINDOW_DAYS)}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) } },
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
  return new Map(studentIds.map((id) => [id, estimate(id)]));
}
