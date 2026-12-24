import { type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { HolidayRange } from "@/lib/circle-days";
import { verr } from "./errors";

// الإجازات السنويّة للمدارس: يدخلها المدير بنفسه (لا تواريخ في الكود)، وتُستثنى من أيّام الحلقات (class-days).

export interface HolidayRow extends HolidayRange { id: string; nameAr: string }
export interface HolidayInput { nameAr: unknown; startsOn: unknown; endsOn: unknown }

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const MAX_DAYS = 366; // أطولُ من سنةٍ ⟵ خطأ كتابةٍ في السنة غالباً

function parseDay(v: unknown): Date {
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || iso(d) !== v) throw verr("holidayDateInvalid");
  return d;
}

function parse(input: HolidayInput) {
  const nameAr = typeof input.nameAr === "string" ? input.nameAr.trim() : "";
  if (!nameAr || nameAr.length > 100) throw verr("holidayNameRequired");
  const startsOn = parseDay(input.startsOn), endsOn = parseDay(input.endsOn);
  if (endsOn < startsOn) throw verr("holidayEndBeforeStart");
  if ((endsOn.getTime() - startsOn.getTime()) / 86_400_000 >= MAX_DAYS) throw verr("holidayTooLong");
  return { nameAr, startsOn, endsOn };
}

export async function listAnnualHolidays(db: Pick<PrismaClient, "annualHoliday"> = prisma): Promise<HolidayRow[]> {
  const rows = await db.annualHoliday.findMany({ where: { deletedAt: null }, orderBy: { startsOn: "asc" } });
  return rows.map((r) => ({ id: r.id, nameAr: r.nameAr, startsOn: iso(r.startsOn), endsOn: iso(r.endsOn) }));
}

/** إضافةٌ (بلا id) أو تعديل. */
export async function saveAnnualHoliday(actorId: string, input: HolidayInput & { id?: string }, db: PrismaClient = prisma): Promise<{ id: string }> {
  const data = parse(input);
  const { id } = input;
  return db.$transaction(async (tx) => {
    if (id && !(await tx.annualHoliday.findFirst({ where: { id, deletedAt: null }, select: { id: true } }))) throw verr("holidayNotFound");
    const row = id
      ? await tx.annualHoliday.update({ where: { id }, data })
      : await tx.annualHoliday.create({ data: { ...data, createdBy: actorId } });
    await tx.auditLog.create({
      data: { action: id ? "UPDATE" : "CREATE", entity: "AnnualHoliday", entityId: row.id, actorId, label: `${data.nameAr} ${iso(data.startsOn)}→${iso(data.endsOn)}` },
    });
    return { id: row.id };
  });
}

/** حذفٌ ناعم. */
export async function deleteAnnualHoliday(actorId: string, id: string, db: PrismaClient = prisma): Promise<void> {
  await db.$transaction(async (tx) => {
    const row = await tx.annualHoliday.findFirst({ where: { id, deletedAt: null }, select: { nameAr: true } });
    if (!row) throw verr("holidayNotFound");
    await tx.annualHoliday.update({ where: { id }, data: { deletedAt: new Date() } });
    await tx.auditLog.create({ data: { action: "DELETE", entity: "AnnualHoliday", entityId: id, actorId, label: row.nameAr } });
  });
}
