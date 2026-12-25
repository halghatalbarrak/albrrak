import { serverText } from "@/i18n/server";
import { ProgramKey, StageKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { addCircleDays, circleDaysBetween } from "@/lib/circle-days";
import { listAnnualHolidays } from "./annual-holidays";
import { estimateKhatmDate, type KhatmResult } from "./estimate-khatm";
import { ayahOrdinal } from "./quran-ordinal";

// التنبّؤ بالمواعيد (الفكرة ٤): على وتيرة الطالب — متى يُتمّ حزبه وحصاده وتخرّجه.
// **إرشاديٌّ لا مُلزِم** (قرار محمد): تقديرٌ يُعرض، لا موعد يُحاسَب عليه. قراءةٌ فقط.

export interface Forecast {
  hasPace: boolean;
  pacePerDay: number | null;      // آياتٌ في اليوم الدراسيّ (حلقةٍ) الواحد
  hizbDoneDate: string | null;    // تقدير إتمام حزبه الحاليّ (جاهزٌ للحصاد)
  khatm: KhatmResult;             // تاريخ الختمة — من الحساب الموحّد (estimate-khatm)
  note: string;                   // تنبيهٌ أنّه إرشاديّ
}

const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** تنبؤٌ لطالبٍ من وتيرة حفظه (آياتٌ متمايزة ÷ أيام الحلقة المنقضية). */
export async function getStudentForecast(
  studentId: string, db: PrismaClient = prisma, today: string = makkahDayDate(new Date()),
): Promise<Forecast> {
  const t = await serverText();
  const note = t("forecastNote");
  const [khatm, holidays] = await Promise.all([estimateKhatmDate(studentId, new Date(`${today}T09:00:00Z`), db), listAnnualHolidays(db)]);
  const none: Forecast = { hasPace: false, pacePerDay: null, hizbDoneDate: null, khatm, note };

  const sessions = await db.dailySession.findMany({
    where: { studentId, hifzMastered: true, hifzFromSurah: { not: null } },
    orderBy: { date: "asc" },
    select: { date: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true },
  });
  if (sessions.length === 0) return none;

  // الآيات المتمايزة المحفوظة + الجبهة (أدنى ترتيبٍ بلغه).
  const memorized = new Set<number>();
  let front = Infinity;
  for (const s of sessions) {
    const lo = ayahOrdinal(s.hifzFromSurah as number, (s.hifzFromAyah ?? 1));
    const hi = ayahOrdinal(s.hifzToSurah as number, (s.hifzToAyah ?? 1));
    for (let o = Math.min(lo, hi); o <= Math.max(lo, hi); o++) memorized.add(o);
    front = Math.min(front, lo, hi);
  }
  const firstDate = iso(sessions[0].date);
  const days = circleDaysBetween(firstDate, today, holidays);
  if (days < 3 || memorized.size === 0) return { ...none, note: t("forecastLater") };
  const pace = memorized.size / days; // آية/يوم حلقة
  if (pace <= 0) return none;

  // حدود مراحل مراقي الفرعية (الأحزاب) بالترتيب — لحساب المتبقّي.
  const subs = await db.stage.findMany({
    where: { kind: StageKind.SUB_STAGE, program: { key: ProgramKey.MARAQI }, fromSurah: { not: null } },
    select: { fromSurah: true, fromAyah: true, toSurah: true, toAyah: true },
  });
  if (subs.length === 0) return none;
  const spans = subs.map((s) => {
    const a = ayahOrdinal(s.fromSurah as number, s.fromAyah as number);
    const b = ayahOrdinal(s.toSurah as number, s.toAyah as number);
    return { lo: Math.min(a, b), hi: Math.max(a, b) };
  });
  const curHizb = spans.find((s) => s.lo <= front && front <= s.hi);

  const remHizb = curHizb ? Math.max(0, front - curHizb.lo) : 0;

  return {
    hasPace: true,
    pacePerDay: Math.round(pace * 10) / 10,
    hizbDoneDate: remHizb > 0 ? addCircleDays(today, Math.ceil(remHizb / pace), holidays) : null,
    khatm,
    note,
  };
}

/** تنبؤ المستخدم عن نفسه (من هويّته). */
export async function getMyForecast(userId: string, db: PrismaClient = prisma): Promise<Forecast> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { student: { select: { id: true } } } });
  if (!user?.student) return { hasPace: false, pacePerDay: null, hizbDoneDate: null, khatm: { kind: "NO_TRACK", donePct: null }, note: "" };
  return getStudentForecast(user.student.id, db);
}
