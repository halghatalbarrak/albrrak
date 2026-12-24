import type { PrismaClient } from "@prisma/client";
import { isClassDay } from "@/lib/circle-days";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { listAnnualHolidays } from "./annual-holidays";
import { verr } from "./errors";

// أيّام الحلقات: ما سُجّل خارجها يُخفى من العرض والعدّ ولا يُحذف، ولا يُقبل فيها تسجيلٌ جديد.
// موضع الطالب في حفظه يُقرأ من جلساته كلّها، فلا يضيع ما أتقنه. ولا يمسّ هذا مُدّكِر.

type Db = Pick<PrismaClient, "annualHoliday">;
const PLATFORM_START = "2025-01-01"; // أقدمُ من أوّل سجلّ
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const day = (x: string | Date): string => makkahDayDate(new Date(x));

/** لماذا لا حلقة في هذا اليوم: اسم الإجازة، أو null لنهاية الأسبوع. وأوّل يوم حلقةٍ بعده. */
export interface NoClass { holiday: string | null; next: string }

export interface DateRange { gte?: Date; gt?: Date; lte?: Date; lt?: Date }

export interface ClassCalendar {
  isClassDay(x: string | Date): boolean;
  /** شرط Prisma على عمود تاريخ: المدى نفسه بلا أيّام غير الحلقات. */
  dates(range?: DateRange): DateRange & { notIn: Date[] };
  noClass(x: string | Date): NoClass | null;
}

export async function classCalendar(db: Db = prisma, now: Date = new Date()): Promise<ClassCalendar> {
  const holidays = await listAnnualHolidays(db);
  const open = (d: string) => isClassDay(d, holidays);
  return {
    isClassDay: (x) => open(day(x)),
    dates: (range = {}) => {
      const from = range.gte ?? range.gt, to = range.lte ?? range.lt;
      const last = to ? iso(to) : addDays(makkahDayDate(now), 7);
      const notIn: Date[] = [];
      for (let d = from ? iso(from) : PLATFORM_START; d <= last; d = addDays(d, 1)) if (!open(d)) notIn.push(new Date(`${d}T00:00:00Z`));
      return { ...range, notIn };
    },
    noClass: (x) => {
      const d = day(x);
      if (open(d)) return null;
      let next = addDays(d, 1);
      while (!open(next)) next = addDays(next, 1);
      return { holiday: holidays.find((h) => h.startsOn <= d && d <= h.endsOn)?.nameAr ?? null, next };
    },
  };
}

/** يرفض التسجيل في غير أيّام الحلقات. */
export async function assertClassDay(date: string | Date, db: Db = prisma): Promise<void> {
  if (!isClassDay(day(date), await listAnnualHolidays(db))) throw verr("notClassDay");
}
