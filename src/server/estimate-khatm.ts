/**
 * بطاقة الختمة المتوقّعة — الحساب الواحد لكلّ مكانٍ تظهر فيه. لا يُحسب الموعد في مكانٍ آخر.
 *
 * طالب مراقي، من حفظه الفعليّ لا من حضوره:
 *   ١. الموضع: أبعد ما بلغه (التسكين أو جلسات الحفظ التي لم تُرصد «لم يُتقن»).
 *   ٢. الوحدات الباقية: من موضعه إلى نهاية مساره، ثم من نهايته إلى نهاية الذي يليه، وهكذا.
 *   ٣. الوتيرة: ما أتمّه من الوحدات في آخر ٣٠ يوماً ÷ الأيّام المرصودة له فيها (بالغياب، فغيابه يؤخّره). وإن كان المرصود
 *      فيها أقلّ من ١٠ أيّام (إجازة) فآخر ٨ أسابيع. وتُقاس كلّ وحدةٍ بمساره يوم أتمّها، ولا يُحسب إنجازاً ما قفزه التسكين.
 *   ٤. التاريخ: أيّام الحلقة اللازمة = الباقي ÷ الوتيرة، تُعَدّ من الغد بلا جمعةٍ وسبتٍ ولا إجازةٍ مُدخلة.
 *   ٥. الموعد السابق: الحساب نفسه كما كان قبل ٣٠ يوماً، ممّا قبلها من أدائه. وبمقارنتهما يُعرف التحسّن والتأخّر.
 *
 * حافظ المُدَّكِر: أيّام الحفظ الباقية (أوجهه غير المحفوظة بحصّة مساره) ÷ نسبة أيّامه المُتمّة، بالمدد نفسها. والبرنامج كلّ
 * الأيّام بلا إجازة.
 *
 * ولا تخمين: من لا يمكن حساب موعده يُعاد سببه.
 */
import { MuddakirDayStatus, MuddakirFaceState, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addCircleDays } from "@/lib/circle-days";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { maraqiKey, pointOfKey, type AyahPoint } from "@/lib/maraqi-order";
import { dayPortion, remainingFaces } from "@/lib/muddakir";
import { listAnnualHolidays } from "./annual-holidays";
import { latestPositionChanges, loadPathStages } from "./muddakir-order";
import { suspendedDays } from "./quran-day-suspension";
import { classCalendar } from "./class-days";
import { restartsSince } from "./maraqi-phase";

export type KhatmResult = { /** المنجز من القرآن %، أو null إن لم يُعرف. */ donePct: number | null } & (
  | {
      kind: "DATE";
      date: string; // يوم مكّة YYYY-MM-DD
      /** الموعد كما كان قبل ٣٠ يوماً. null = سجلّه لا يكفي للمقارنة. */
      previousDate: string | null;
      remainingUnits: number;
      /** آخر يومٍ في الإجازات المُدخلة من اليوم فصاعداً. null = لا إجازة مُدخلة، فلم تُحسب. */
      holidaysThrough: string | null;
    }
  | { kind: "INSUFFICIENT_DATA" | "NO_PROGRESS" | "NO_TRACK" | "PAUSED" | "COMPLETE" }
);

/** ما تُقاس به الوتيرة الحاليّة، وما يُقارَن به. */
const RECENT_DAYS = 30;
const WIDE_DAYS = 56;
const MIN_DAYS = 10; // أسبوعا حلقة
/** أقلّ ما يُقاس به الموعد السابق: أسبوع. */
const MIN_DAYS_BEFORE = 5;
/** أبعد من هذا ليس تقديراً نافعاً: نحو ٣٠ سنة. */
const MAX_NEEDED_DAYS = 7_500;

const dval = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const FACES_TOTAL = 604;

/** أوجه المحفوظ إلى موضعٍ بترتيب مراقي (الفاتحة، ثمّ الناس صعوداً إلى البقرة). */
export function facesMemorized(at: AyahPoint, faces: readonly { page: number; toSurah: number; toAyah: number }[]): number {
  const pageOf = (surah: number, ayah: number): number =>
    faces.find((f) => surah < f.toSurah || (surah === f.toSurah && ayah <= f.toAyah))?.page ?? FACES_TOTAL;
  const before = at.surah === 1 ? FACES_TOTAL - 1 : pageOf(at.surah, 1) - 2; // ما قبل السورة، بلا الفاتحة
  const restOfSurah = (at.surah === 114 ? FACES_TOTAL : pageOf(at.surah + 1, 1)) - pageOf(at.surah, at.ayah);
  return Math.min(FACES_TOTAL, Math.max(0, FACES_TOTAL - before - restOfSurah));
}
const pctOf = (faces: number) => Math.floor((faces / FACES_TOTAL) * 100);

export async function estimateKhatmDate(studentId: string, now: Date = new Date(), db: PrismaClient = prisma): Promise<KhatmResult> {
  return (await estimateKhatmDates([studentId], now, db)).get(studentId)!;
}

/** لمجموعة طلاب باستعلاماتٍ ثابتة العدد. */
export async function estimateKhatmDates(studentIds: string[], now: Date = new Date(), db: PrismaClient = prisma): Promise<Map<string, KhatmResult>> {
  const today = makkahDayDate(now);
  const cutoff = addDays(today, -RECENT_DAYS);
  const mine = { studentId: { in: studentIds } };
  const calendar = await classCalendar(db, now);
  const [assignments, tracks, allSessions, placements, attendance, holidays] = await Promise.all([
    db.trackAssignment.findMany({ where: mine, orderBy: { startedAt: "asc" }, select: { studentId: true, trackId: true, startedAt: true, endedAt: true, track: { select: { programId: true, ordinal: true } } } }),
    db.track.findMany({ where: { isActive: true }, orderBy: { ordinal: "asc" }, select: { id: true, programId: true, ordinal: true } }),
    db.dailySession.findMany({
      where: { ...mine, hifzToSurah: { not: null }, OR: [{ hifzMastered: true }, { hifzMastered: null }], date: { lte: dval(today) } }, orderBy: { date: "asc" },
      select: { studentId: true, date: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true },
    }),
    db.maraqiPlacement.findMany({ where: { ...mine, reachedSurah: { not: null } }, select: { studentId: true, reachedSurah: true, reachedAyah: true } }),
    db.attendance.findMany({ where: { ...mine, date: calendar.dates({ gt: dval(addDays(cutoff, -WIDE_DAYS)), lte: dval(today) }) }, select: { studentId: true, date: true } }),
    listAnnualHolidays(db),
  ]);
  const restarts = await restartsSince(db, studentIds); // من أُعيد فجلساته بعد الإعادة وحدها
  const sessions = allSessions.filter((s) => s.date >= (restarts.get(s.studentId) ?? s.date));
  const [units, faces] = await Promise.all([
    db.trackUnit.findMany({ where: { trackId: { in: [...new Set([...tracks.map((t) => t.id), ...assignments.map((a) => a.trackId)])] } }, select: { trackId: true, startSurah: true, startAyah: true, endSurah: true, endAyah: true } }),
    sessions.length || placements.length ? db.mushafFace.findMany({ orderBy: { page: "asc" }, select: { page: true, toSurah: true, toAyah: true } }) : [],
  ]);
  const unitsOf = new Map<string, { starts: number[]; end: number }>();
  for (const u of units) {
    const t = unitsOf.get(u.trackId) ?? { starts: [], end: 0 };
    t.starts.push(maraqiKey(u.startSurah, u.startAyah));
    t.end = Math.max(t.end, maraqiKey(u.endSurah, u.endAyah));
    unitsOf.set(u.trackId, t);
  }
  const by = <T extends { studentId: string }>(rows: T[]) => {
    const out = new Map<string, T[]>();
    for (const r of rows) (out.get(r.studentId) ?? out.set(r.studentId, []).get(r.studentId)!).push(r);
    return out;
  };
  const [assignmentsOf, sessionsOf, attendanceOf] = [by(assignments), by(sessions), by(attendance)];
  const placedAt = new Map(placements.map((p) => [p.studentId, maraqiKey(p.reachedSurah!, p.reachedAyah ?? 1)]));
  const holidaysThrough = holidays.filter((h) => h.endsOn >= today).reduce<string | null>((a, h) => (a && a > h.endsOn ? a : h.endsOn), null);

  const estimate = (id: string): KhatmResult => {
    const history = assignmentsOf.get(id) ?? [];
    const current = history.findLast((a) => !a.endedAt); // الأحدث يغلب
    const mySessions = (sessionsOf.get(id) ?? []).map((s) => ({
      day: isoOf(s.date), from: s.hifzFromSurah === null ? null : maraqiKey(s.hifzFromSurah, s.hifzFromAyah ?? 1), to: maraqiKey(s.hifzToSurah!, s.hifzToAyah ?? 1),
    }));
    const placed = placedAt.get(id) ?? -1;
    /** موضعه في نهاية يوم. والتسكين موضعٌ معتبرٌ أبداً، فلا يُحسب إنجازاً في المقارنة. */
    const positionOn = (day: string) => mySessions.reduce((at, s) => (s.day <= day ? Math.max(at, s.to) : at), placed);
    const here = positionOn(today);
    const donePct = here < 0 ? 0 : faces.length ? pctOf(facesMemorized(pointOfKey(here), faces)) : null;
    if (!current) return { kind: "NO_TRACK", donePct };

    const program = tracks.filter((t) => t.programId === current.track.programId && unitsOf.has(t.id));
    const khatmEnd = program.length ? unitsOf.get(program.at(-1)!.id)!.end : 0;
    if (khatmEnd > 0 && here >= khatmEnd) return { kind: "COMPLETE", donePct: 100 };

    /** مساره في أوّل يومٍ ما (انتقاله يقع بعد حفظ يومه). ومن سُجّل مساره بعد حفظه فأوّل مساراته. */
    const trackOn = (day: string) => history.findLast((a) => makkahDayDate(a.startedAt) < day) ?? history[0]!;
    const unitsLeft = (from: number, ordinal: number): number => {
      let at = from, left = 0;
      for (const t of program) {
        if (t.ordinal < ordinal) continue;
        const { starts, end } = unitsOf.get(t.id)!;
        left += starts.filter((k) => k > at).length;
        at = Math.max(at, end);
      }
      return left;
    };
    /** أيّامه المرصودة بعد `from` إلى `to`، وما أتمّه فيها من الوحدات. */
    const performance = (from: string, to: string): { days: number; units: number } => {
      const within = (d: string) => d > from && d <= to;
      const worked = mySessions.filter((s) => within(s.day));
      const days = new Set([...(attendanceOf.get(id) ?? []).map((a) => isoOf(a.date)).filter(within), ...worked.map((s) => s.day)]);
      let at = positionOn(from), done = 0;
      for (const s of worked) {
        const start = s.from === null ? at : Math.max(at, s.from - 1);
        if (s.to > start) done += (unitsOf.get(trackOn(s.day).trackId)?.starts ?? []).filter((k) => k > start && k <= s.to).length;
        at = Math.max(at, s.to);
      }
      return { days: days.size, units: done };
    };
    const dateFrom = (day: string, left: number, p: { days: number; units: number }): string | null => {
      const needed = p.units ? Math.ceil((left * p.days) / p.units) : Infinity;
      return needed <= MAX_NEEDED_DAYS ? addCircleDays(day, needed, holidays) : null;
    };

    const remainingUnits = unitsLeft(here, current.track.ordinal);
    if (remainingUnits === 0) return khatmEnd > 0 ? { kind: "COMPLETE", donePct: 100 } : { kind: "INSUFFICIENT_DATA", donePct };
    const recent = performance(cutoff, today);
    const enough = recent.days >= MIN_DAYS;
    const pace = enough ? recent : performance(addDays(today, -WIDE_DAYS), today);
    if (pace.days < MIN_DAYS) return { kind: "INSUFFICIENT_DATA", donePct };
    const date = dateFrom(today, remainingUnits, pace);
    if (!date) return { kind: "NO_PROGRESS", donePct };

    const before = performance(addDays(cutoff, -WIDE_DAYS), cutoff);
    const previousDate = enough && before.days >= MIN_DAYS_BEFORE
      ? dateFrom(cutoff, unitsLeft(positionOn(cutoff), trackOn(addDays(cutoff, 1)).track.ordinal), before) : null;
    return { kind: "DATE", date, previousDate, remainingUnits, holidaysThrough, donePct };
  };
  const tracked = new Set(assignments.filter((a) => !a.endedAt).map((a) => a.studentId));
  const hafiz = await estimateHafiz(studentIds.filter((id) => !tracked.has(id)), today, db);
  return new Map(studentIds.map((id) => [id, hafiz.get(id) ?? estimate(id)]));
}

/** ختمة حافظ المُدَّكِر — لمن له ملفٌّ فيه وحده. */
async function estimateHafiz(ids: string[], today: string, db: PrismaClient): Promise<Map<string, KhatmResult>> {
  const profiles = ids.length ? await db.muddakirProfile.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, track: true, phase: true, mode: true, fromNas: true } }) : [];
  if (!profiles.length) return new Map();
  const mine = { studentId: { in: profiles.map((p) => p.studentId) } };
  const cutoff = addDays(today, -RECENT_DAYS);
  const [done, days] = await Promise.all([
    db.muddakirFace.findMany({ where: { ...mine, state: { not: MuddakirFaceState.NEW } }, select: { studentId: true, page: true, firstMemorizedOn: true } }),
    db.muddakirDay.findMany({ where: { ...mine, dayDate: { gte: dval(addDays(cutoff, -WIDE_DAYS)), lt: dval(today) } }, select: { studentId: true, dayDate: true, status: true } }),
  ]);
  const [bounds, moved, suspended] = await Promise.all([loadPathStages(db).catch(() => []), latestPositionChanges(db, profiles.map((p) => p.studentId)), suspendedDays(db, profiles.map((p) => p.studentId))]);

  const one = (p: (typeof profiles)[number]): KhatmResult => {
    if (p.phase !== "MEMORIZE") return { kind: "COMPLETE", donePct: 100 };
    const mineDone = done.filter((f) => f.studentId === p.studentId);
    const donePct = pctOf(mineDone.length);
    if (!bounds.length) return { kind: "INSUFFICIENT_DATA", donePct };
    /** الأوجه الباقية وأيّام حفظها، بما حُفظ إلى يوم. */
    const leftOn = (day: string): { faces: number; days: number } => {
      const known = new Set(mineDone.filter((f) => !f.firstMemorizedOn || isoOf(f.firstMemorizedOn) <= day).map((f) => f.page));
      const left = remainingFaces(bounds, p.fromNas, known, moved.get(p.studentId)?.start ?? null);
      let need = 0;
      for (let i = 0; i < left.length; need++) i += dayPortion(left, p.track, i).length;
      return { faces: left.length, days: need };
    };
    const left = leftOn(today);
    if (!left.faces) return { kind: "COMPLETE", donePct: 100 };
    if (p.mode !== "ACTIVE") return { kind: "PAUSED", donePct };

    const isKept = (d: { status: MuddakirDayStatus }) => d.status === MuddakirDayStatus.COMPLETE || d.status === MuddakirDayStatus.MADE_UP;
    const statusOf = new Map(days.filter((d) => d.studentId === p.studentId).map((d) => [isoOf(d.dayDate), d]));
    // الأيّام من أوّل يومٍ له في المدّة، سوى أيّام العذر والإيقاف. واليوم الذي لا صفّ له لم يُتمّ.
    const performance = (from: string, to: string): { total: number; kept: number } => {
      const first = [...statusOf.keys()].filter((d) => d >= from && d < to).sort()[0];
      let total = 0, kept = 0;
      for (let d = first ?? to; d < to; d = addDays(d, 1)) {
        const row = statusOf.get(d);
        if (row && isKept(row)) kept++;
        else if (row?.status === MuddakirDayStatus.EXCUSED || suspended(p.studentId, d)) continue;
        total++;
      }
      return { total, kept };
    };
    const dateFrom = (day: string, need: number, x: { total: number; kept: number }): string | null => {
      const needed = x.kept ? Math.ceil((need * x.total) / x.kept) : Infinity;
      return needed <= MAX_NEEDED_DAYS ? addDays(day, needed) : null;
    };
    const recent = performance(cutoff, today);
    const enough = recent.total >= MIN_DAYS;
    const pace = enough ? recent : performance(addDays(today, -WIDE_DAYS), today);
    if (pace.total < MIN_DAYS) return { kind: "INSUFFICIENT_DATA", donePct };
    const date = dateFrom(today, left.days, pace);
    if (!date) return { kind: "NO_PROGRESS", donePct };
    const before = performance(addDays(cutoff, -WIDE_DAYS), cutoff);
    const previousDate = enough && before.total >= MIN_DAYS_BEFORE ? dateFrom(cutoff, leftOn(cutoff).days, before) : null;
    return { kind: "DATE", date, previousDate, remainingUnits: left.faces, holidaysThrough: date, donePct }; // لا إجازات تُستثنى
  };
  return new Map(profiles.map((p) => [p.studentId, one(p)]));
}
