import { enrolledIn } from "./admin-modes";
import type { PrismaClient } from "@prisma/client";

import { khatmTrend, type HijriSpan } from "@/lib/hijri-span";
import { hijriSpan } from "@/lib/hijri-span";
import { makkahDayDate, makkahDayStart } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { estimateKhatmDates } from "./estimate-khatm";

// بطاقات الختمة لمن يكفلهم المانح: طلاب حلقاته (DonorCircle) بلا اسمٍ ولا معرّف، والمدّة تقريبيّة بلا تاريخٍ دقيق.

export type SponsoredKhatm = { donePct: number | null } & (
  | { kind: "ABOUT"; left: HijriSpan; trend: { kind: "AHEAD" | "BEHIND"; span: HijriSpan } | { kind: "SAME" | "NOT_ENOUGH" } }
  | { kind: "INSUFFICIENT_DATA" | "NO_PROGRESS" | "NO_TRACK" | "PAUSED" | "COMPLETE" }
);
export interface SponsoredCircle { circleName: string; students: SponsoredKhatm[] }

/** إلى أقرب شهر، وأقلّ من شهرٍ يُعدّ شهراً. */
const toMonths = (s: HijriSpan): HijriSpan => {
  const months = Math.max(1, s.years * 12 + s.months + (s.days >= 15 ? 1 : 0));
  return { years: Math.floor(months / 12), months: months % 12, days: 0 };
};

export async function getSponsoredKhatm(donorId: string, now: Date = new Date(), db: PrismaClient = prisma): Promise<SponsoredCircle[]> {
  const day = makkahDayStart(now), today = makkahDayDate(now);
  const links = await db.donorCircle.findMany({ where: { donorId, startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] }, select: { circleId: true } });
  const circles = await db.circle.findMany({
    where: { id: { in: links.map((l) => l.circleId) }, deletedAt: null }, orderBy: { nameAr: "asc" },
    select: { nameAr: true, enrollments: { where: { ...enrolledIn("circles"), student: { deletedAt: null } }, select: { studentId: true } } },
  });
  const khatm = await estimateKhatmDates([...new Set(circles.flatMap((c) => c.enrollments.map((e) => e.studentId)))], now, db);
  return circles.map((c) => ({
    circleName: c.nameAr,
    students: [...new Set(c.enrollments.map((e) => e.studentId))].map((id): SponsoredKhatm => {
      const k = khatm.get(id)!;
      if (k.kind !== "DATE") return { kind: k.kind, donePct: k.donePct };
      const t = khatmTrend(k.date, k.previousDate);
      return { kind: "ABOUT", donePct: k.donePct, left: toMonths(hijriSpan(today, k.date)), trend: "span" in t ? { kind: t.kind, span: toMonths(t.span) } : t };
    }).sort((a, b) => (b.donePct ?? -1) - (a.donePct ?? -1)), // لا ترتيب يدلّ على صاحبه
  }));
}
