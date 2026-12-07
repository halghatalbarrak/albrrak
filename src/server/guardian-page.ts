import { PurchaseRequestStatus, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { makkahDayDate, makkahDayStart } from "@/lib/makkah-day";
import { getBalance } from "./economy";
import { roadmapsForStudent } from "./gamification/roadmap";
import { estimateKhatmDate } from "./estimate-khatm";
import { weekStartSunday } from "./guardian-messages";

// صفحة وليّ الأمر: أبناؤه المرتبطون، حضورهم في اليوم المحدّد، ما سُمِّعوا، نقاطهم، الخطوة القادمة.

export interface ChildAttendance {
  status: "PRESENT" | "LATE" | "LEFT_EARLY" | "EXCUSED" | "ABSENT" | null;
}

export interface ChildSession {
  hifzFromSurah: number | null;
  hifzFromAyah: number | null;
  hifzToSurah: number | null;
  hifzToAyah: number | null;
  tarseekhDone: boolean | null;
  murajaahDone: boolean | null;
}

export type KhatmSummary =
  | { kind: "DATE"; dateIso: string; remainingUnits: number }
  | { kind: "INSUFFICIENT_DATA" }
  | { kind: "NO_TRACK" }
  | { kind: "COMPLETE" };

export interface ChildData {
  studentId: string;
  name: string;
  programName: string | null;
  attendance: ChildAttendance;
  session: ChildSession | null;
  points: number;
  nextStationLabel: string | null;
  todayPoints: number;
  weekPoints: number;
  khatmEstimate: KhatmSummary | null;
}

/**
 * date: "YYYY-MM-DD" بتوقيت مكّة (اختياريّ — يُفترض اليوم الحاليّ إن لم يُحدَّد).
 * يُعيد فقط أبناء هذا الوليّ — IDOR محمي بالاستعلام نفسه (guardianId = guardianUserId).
 */
export async function getGuardianChildrenData(
  guardianUserId: string,
  date?: string,
  db: PrismaClient = prisma,
): Promise<ChildData[]> {
  const links = await db.guardianLink.findMany({
    where: {
      guardianId: guardianUserId,
      status: { not: "UNLINKED" },
    },
    select: { studentId: true },
  });

  if (links.length === 0) return [];

  const studentIds = links.map((l) => l.studentId);

  const ref = date ? new Date(`${date}T12:00:00+03:00`) : new Date();
  const dayStart = makkahDayStart(ref);
  const nextDayStart = new Date(dayStart.getTime() + 86_400_000);
  const wkStart = weekStartSunday(dayStart);

  const [students, attendances, sessions, txns] = await Promise.all([
    db.student.findMany({
      where: { id: { in: studentIds }, deletedAt: null },
      select: {
        id: true,
        user: { select: { nameAsInId: true } },
        enrollments: {
          where: { endedAt: null },
          select: { program: { select: { nameAr: true } } },
          take: 1,
        },
      },
    }),
    db.attendance.findMany({
      where: { studentId: { in: studentIds }, date: dayStart },
      select: { studentId: true, status: true },
    }),
    db.dailySession.findMany({
      where: { studentId: { in: studentIds }, date: dayStart },
      select: {
        studentId: true,
        hifzFromSurah: true, hifzFromAyah: true,
        hifzToSurah: true, hifzToAyah: true,
        tarseekhDone: true, murajaahDone: true,
      },
    }),
    db.pointTransaction.findMany({
      where: { studentId: { in: studentIds }, createdAt: { gte: wkStart } },
      select: { studentId: true, amount: true, createdAt: true },
    }),
  ]);

  // حساب النقاط اليوميّة والأسبوعيّة دفعةً
  const todayPtsMap = new Map<string, number>();
  const weekPtsMap = new Map<string, number>();
  for (const t of txns) {
    const isToday = t.createdAt >= dayStart && t.createdAt < nextDayStart;
    if (isToday) todayPtsMap.set(t.studentId, (todayPtsMap.get(t.studentId) ?? 0) + t.amount);
    weekPtsMap.set(t.studentId, (weekPtsMap.get(t.studentId) ?? 0) + t.amount);
  }

  const attendanceByStudent = new Map(attendances.map((a) => [a.studentId, a.status]));
  const sessionByStudent = new Map(sessions.map((s) => [s.studentId, s]));

  const results: ChildData[] = [];
  for (const student of students) {
    const [points, roadmaps, khatmRaw] = await Promise.all([
      getBalance(student.id, db),
      roadmapsForStudent(student.id, db).catch(() => []),
      estimateKhatmDate(student.id, ref, db).catch(() => null),
    ]);

    const currentStation = roadmaps.flatMap((r) =>
      r.stations.filter((s) => s.state === "CURRENT").map((s) => s.label),
    )[0] ?? null;

    let khatmEstimate: KhatmSummary | null = null;
    if (khatmRaw) {
      if (khatmRaw.kind === "DATE") {
        khatmEstimate = { kind: "DATE", dateIso: khatmRaw.date.toISOString(), remainingUnits: khatmRaw.remainingUnits };
      } else {
        khatmEstimate = { kind: khatmRaw.kind };
      }
    }

    const sess = sessionByStudent.get(student.id) ?? null;
    const attendStatus = attendanceByStudent.get(student.id) ?? null;

    results.push({
      studentId: student.id,
      name: student.user.nameAsInId,
      programName: student.enrollments[0]?.program?.nameAr ?? null,
      attendance: { status: attendStatus as ChildAttendance["status"] },
      session: sess
        ? {
            hifzFromSurah: sess.hifzFromSurah,
            hifzFromAyah: sess.hifzFromAyah,
            hifzToSurah: sess.hifzToSurah,
            hifzToAyah: sess.hifzToAyah,
            tarseekhDone: sess.tarseekhDone,
            murajaahDone: sess.murajaahDone,
          }
        : null,
      points,
      nextStationLabel: currentStation,
      todayPoints: todayPtsMap.get(student.id) ?? 0,
      weekPoints: weekPtsMap.get(student.id) ?? 0,
      khatmEstimate,
    });
  }

  return results;
}

/** اليوم الحاليّ بتوقيت مكّة (YYYY-MM-DD). */
export function guardianToday(): string {
  return makkahDayDate(new Date());
}

/** عدد الأحداث والطلبات المعلّقة لوليّ الأمر. */
export async function getGuardianDashboardCounts(
  guardianUserId: string,
  db: PrismaClient = prisma,
): Promise<{ pendingEventsCount: number; pendingMarketCount: number }> {
  const links = await db.guardianLink.findMany({
    where: { guardianId: guardianUserId, status: { not: "UNLINKED" } },
    select: { studentId: true },
  });

  const studentIds = links.map((l) => l.studentId);

  if (studentIds.length === 0) return { pendingEventsCount: 0, pendingMarketCount: 0 };

  const now = new Date();

  const [openMetas, existingConsents, marketCount] = await Promise.all([
    db.eventMeta.findMany({
      where: { publishedAt: { not: null }, consentDeadline: { gt: now } },
      select: { id: true, targetCircleIds: true },
    }),
    db.eventConsent.findMany({
      where: { studentId: { in: studentIds } },
      select: { eventMetaId: true, studentId: true },
    }),
    db.purchaseRequest.count({
      where: { guardianUserId, status: PurchaseRequestStatus.PENDING_GUARDIAN },
    }),
  ]);

  if (openMetas.length === 0) return { pendingEventsCount: 0, pendingMarketCount: marketCount };

  const studentCircles = await db.enrollment.findMany({
    where: { studentId: { in: studentIds }, endedAt: null, circleId: { not: null } },
    select: { studentId: true, circleId: true },
  });

  const circlesByStudent = new Map<string, Set<string>>();
  for (const e of studentCircles) {
    if (!e.circleId) continue;
    if (!circlesByStudent.has(e.studentId)) circlesByStudent.set(e.studentId, new Set());
    circlesByStudent.get(e.studentId)!.add(e.circleId);
  }

  const consentedKeys = new Set(existingConsents.map((c) => `${c.eventMetaId}:${c.studentId}`));

  let pendingEventsCount = 0;
  for (const meta of openMetas) {
    const targetAll = meta.targetCircleIds.length === 0;
    for (const studentId of studentIds) {
      const circles = circlesByStudent.get(studentId) ?? new Set();
      const eventTargetsChild = targetAll || meta.targetCircleIds.some((cid) => circles.has(cid));
      if (!eventTargetsChild) continue;
      if (!consentedKeys.has(`${meta.id}:${studentId}`)) {
        pendingEventsCount++;
        break;
      }
    }
  }

  return { pendingEventsCount, pendingMarketCount: marketCount };
}
