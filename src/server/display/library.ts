import { type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { PRAYERS } from "@/lib/display-schedule";
import { AD_SLOT, DEFAULT_SLOT, FIRST_YEAR, LAST_YEAR, hijriOf, isDated, isImageSlot, isSpecial, pickImages, type SeasonDate } from "@/lib/display-seasons";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { verr } from "@/server/errors";
import { assertDisplayAdmin } from "./guard";

// ═══════════════ صور المسجد والمواسم (بند ١٠) ═══════════════
// مكتبةٌ واحدة لشاشات المسجد: لكلّ عامٍ هجريّ شهوره ومواسمه وإعلاناته ومددها، والافتراضيّة مشتركة.
// كلّ إجراءٍ خلف حارس إدارة الشاشات، والحذف ناعم.

export const DURATIONS: readonly number[] = [10, 20, 30, 60];
export const DEFAULT_VIEW = { perView: 1, durationSec: 20 };
const MAX_AD_TEXT = 300, MAX_EVERY = 50, MAIN = "main";

const iso = (d: Date): string => d.toISOString().slice(0, 10);

const parseYear = (v: unknown): number => {
  if (!Number.isInteger(v) || (v as number) < FIRST_YEAR || (v as number) > LAST_YEAR) throw verr("displayYearRange");
  return v as number;
};

/** خانة الصورة وعامها معاً: الافتراضيّة بلا عام، وما سواها بعام. */
function parsePlace(slot: unknown, year: unknown): { slot: string; year: number | null } {
  if (typeof slot !== "string" || !(isImageSlot(slot) || slot === AD_SLOT)) throw verr("displaySlotInvalid");
  return { slot, year: slot === DEFAULT_SLOT ? null : parseYear(year) };
}

function parseDuration(v: unknown): number | null {
  if (v === null) return null;
  if (!DURATIONS.includes(v as number)) throw verr("displayDurationChoice");
  return v as number;
}

function parseRange(from: unknown, to: unknown): { startsOn: Date; endsOn: Date } {
  const day = (v: unknown): Date => {
    const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || iso(d) !== v) throw verr("displayDateInvalid");
    return d;
  };
  const startsOn = day(from), endsOn = day(to);
  if (endsOn < startsOn) throw verr("displayEndBeforeStart");
  return { startsOn, endsOn };
}

const parseEvery = (v: unknown): number => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > MAX_EVERY) throw verr("displayAdEvery");
  return v as number;
};

const parseText = (v: unknown): string => {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t || t.length > MAX_AD_TEXT) throw verr("displayAdText");
  return t;
};

export async function hijriAdjust(db: PrismaClient = prisma): Promise<number> {
  return (await db.displayConfig.findUnique({ where: { id: MAIN }, select: { hijriAdjust: true } }))?.hijriAdjust ?? 0;
}

export async function seasonDates(db: PrismaClient = prisma): Promise<(SeasonDate & { nameAr: string | null })[]> {
  const rows = await db.displaySeasonDate.findMany({ orderBy: { startsOn: "asc" } });
  return rows.map((r) => ({ year: r.year, season: r.season, nameAr: r.nameAr, startsOn: iso(r.startsOn), endsOn: iso(r.endsOn) }));
}

export interface ImageRow {
  id: string; year: number | null; slot: string; imageUrl: string | null; textAr: string | null; hidden: boolean;
  durationSec: number | null; prayers: string[]; everyN: number | null; startsOn: string | null; endsOn: string | null;
}

/** الصور والإعلانات غير المحذوفة بترتيبها. */
export async function listImages(where: { year?: { in: number[] } } = {}, db: PrismaClient = prisma): Promise<ImageRow[]> {
  const rows = await db.displayImage.findMany({ where: { deletedAt: null, ...(where.year ? { OR: [{ year: null }, { year: where.year }] } : {}) }, orderBy: [{ ordinal: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({
    id: r.id, year: r.year, slot: r.slot, imageUrl: r.imageUrl, textAr: r.textAr, hidden: r.hidden, durationSec: r.durationSec, prayers: r.prayers,
    everyN: r.everyN, startsOn: r.startsOn && iso(r.startsOn), endsOn: r.endsOn && iso(r.endsOn),
  }));
}

/** كلّ ما تعرضه صفحة «الصور والمواسم» لعامٍ (الحاليّ إن لم يُحدَّد). */
export async function getLibrary(year: number | null, db: PrismaClient = prisma, now: Date = new Date()) {
  const adjust = await hijriAdjust(db);
  const today = makkahDayDate(now);
  const currentYear = Math.min(LAST_YEAR, Math.max(FIRST_YEAR, hijriOf(today, adjust).year));
  const y = year === null ? currentYear : parseYear(year);
  const [images, dates, view, counts, all] = await Promise.all([
    listImages({ year: { in: [y] } }, db), seasonDates(db), db.displayYear.findUnique({ where: { year: y } }),
    db.displayImage.groupBy({ by: ["year"], where: { deletedAt: null, year: { not: null } }, _count: { _all: true } }), listImages({}, db),
  ]);
  const shown = pickImages(today, "DHUHR", all.filter((i) => i.slot !== AD_SLOT), { adjust, dates });
  return {
    year: y, currentYear, today, adjust,
    /** اليوم الذي يُكتب تاريخه الهجريّ بعد التعديل */ hijriDay: addDays(today, adjust),
    view: view ? { perView: view.perView, durationSec: view.durationSec } : DEFAULT_VIEW,
    images, dates: dates.filter((d) => d.year === y), shownSlot: shown.images.length ? shown.slot : null, shownYear: shown.year,
    counts: Object.fromEntries(counts.map((c) => [c.year!, c._count._all])) as Record<string, number>,
  };
}

const nextOrdinal = async (year: number | null, slot: string, db: Pick<PrismaClient, "displayImage">): Promise<number> =>
  ((await db.displayImage.aggregate({ where: { year, slot }, _max: { ordinal: true } }))._max.ordinal ?? -1) + 1;

/** يتحقّق من مكان الصورة قبل رفعها، فلا يُرفع ملفٌّ لا سجلّ له. */
export const checkPlace = parsePlace;

/** صورةٌ جديدة في خانة. والإعلان يبدأ من اليوم أسبوعاً، بعد كلّ ثلاث صور، ثمّ يعدّله المدير. */
export async function addImage(actorId: string, input: { slot: unknown; year: unknown; imageUrl?: string; textAr?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ id: string }> {
  await assertDisplayAdmin(actorId, db);
  const { slot, year } = parsePlace(input.slot, input.year);
  const ad = slot === AD_SLOT;
  if (!input.imageUrl && !ad) throw verr("displayImageUrlRequired");
  const today = makkahDayDate(now);
  return db.displayImage.create({
    data: {
      slot, year, ordinal: await nextOrdinal(year, slot, db), createdBy: actorId,
      ...(input.imageUrl ? { imageUrl: input.imageUrl } : { textAr: parseText(input.textAr) }),
      ...(ad ? { everyN: 3, ...parseRange(today, addDays(today, 6)) } : {}),
    },
    select: { id: true },
  });
}

export interface ImagePatch { hidden?: unknown; durationSec?: unknown; prayers?: unknown; everyN?: unknown; startsOn?: unknown; endsOn?: unknown; textAr?: unknown }

export async function setImage(actorId: string, id: string, patch: ImagePatch, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorId, db);
  const row = await db.displayImage.findFirst({ where: { id, deletedAt: null } });
  if (!row) throw verr("displayImageNotFound");
  const ad = row.slot === AD_SLOT;
  let prayers: string[] | undefined;
  if (patch.prayers !== undefined) {
    const p = patch.prayers;
    if (ad || !Array.isArray(p) || p.some((x) => !(PRAYERS as readonly unknown[]).includes(x))) throw verr("displayPrayersInvalid");
    // اختيار الصلوات كلّها = كلّ الأوقات.
    prayers = new Set(p).size === PRAYERS.length ? [] : PRAYERS.filter((x) => p.includes(x));
  }
  await db.displayImage.update({
    where: { id },
    data: {
      ...(typeof patch.hidden === "boolean" ? { hidden: patch.hidden } : {}),
      ...(patch.durationSec !== undefined ? { durationSec: parseDuration(patch.durationSec) } : {}),
      ...(prayers ? { prayers } : {}),
      ...(ad && patch.everyN !== undefined ? { everyN: parseEvery(patch.everyN) } : {}),
      ...(ad && patch.startsOn !== undefined ? parseRange(patch.startsOn, patch.endsOn) : {}),
      ...(row.textAr !== null && patch.textAr !== undefined ? { textAr: parseText(patch.textAr) } : {}),
    },
  });
}

/** يرتّب صور خانة. معرّفٌ من خانةٍ أخرى لا يتأثّر. */
export async function reorderImages(actorId: string, slot: unknown, year: unknown, ids: string[], db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorId, db);
  const place = parsePlace(slot, year);
  await db.$transaction(ids.map((id, ordinal) => db.displayImage.updateMany({ where: { id, ...place }, data: { ordinal } })));
}

/** حذفٌ ناعم. */
export async function deleteImage(actorId: string, id: string, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorId, db);
  await db.$transaction(async (tx) => {
    const done = await tx.displayImage.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: actorId } });
    if (!done.count) throw verr("displayImageNotFound");
    await tx.auditLog.create({ data: { action: "DELETE", entity: "DisplayImage", entityId: id, actorId, label: "صورة شاشة المسجد" } });
  });
}

export async function setYearView(actorId: string, year: unknown, perView: unknown, durationSec: unknown, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorId, db);
  const y = parseYear(year);
  const sec = parseDuration(durationSec);
  if (![1, 2, 3].includes(perView as number) || sec === null) throw verr("displayViewInvalid");
  const data = { perView: perView as number, durationSec: sec };
  await db.displayYear.upsert({ where: { year: y }, update: data, create: { year: y, ...data } });
}

/** موعد موسمٍ يحدّده المدير. بلا تواريخ ⟵ يُزال الموعد وتبقى صوره. */
export async function setSeasonDate(actorId: string, input: { year: unknown; season: unknown; startsOn: unknown; endsOn: unknown; nameAr?: unknown }, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorId, db);
  const year = parseYear(input.year), { season } = input;
  if (typeof season !== "string" || !isDated(season)) throw verr("displaySlotInvalid");
  if (!input.startsOn && !input.endsOn) { await db.displaySeasonDate.deleteMany({ where: { year, season } }); return; }
  const nameAr = isSpecial(season) && typeof input.nameAr === "string" ? input.nameAr.trim().slice(0, 60) || null : null;
  const data = { ...parseRange(input.startsOn, input.endsOn), nameAr };
  await db.displaySeasonDate.upsert({ where: { year_season: { year, season } }, update: data, create: { year, season, ...data } });
}

export async function setHijriAdjust(actorId: string, value: unknown, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorId, db);
  if (![-1, 0, 1].includes(value as number)) throw verr("displayHijriAdjustRange");
  await db.displayConfig.upsert({ where: { id: MAIN }, update: { hijriAdjust: value as number }, create: { id: MAIN, hijriAdjust: value as number } });
}

/** أوّل يومٍ من العام الهجريّ (YYYY-MM-DD). */
function yearStart(year: number): string {
  let d = addDays("2026-06-01", Math.round((year - 1448) * 354.367));
  while (hijriOf(d).year < year) d = addDays(d, 1);
  while (hijriOf(addDays(d, -1)).year === year) d = addDays(d, -1);
  return d;
}

/**
 * ينسخ صور عامٍ كامل (الشهور والمواسم والإعلانات ومددها وطريقة العرض) إلى عامٍ آخر.
 * الخانة التي فيها صورٌ في العام المختار تبقى كما هي، فلا تتكرّر الصور ولا يضيع تعديل.
 * والإعلانات تُنقل إلى الموعد الهجريّ المقابل. مواعيد الدراسة والحفل لا تُنسخ: يحدّدها المدير لكلّ عام.
 */
export async function copyYear(actorId: string, from: unknown, to: unknown, db: PrismaClient = prisma): Promise<{ copied: number }> {
  await assertDisplayAdmin(actorId, db);
  const src = parseYear(from), dst = parseYear(to);
  if (src >= dst) throw verr("displayCopyFromEarlier");
  const shift = (Date.parse(yearStart(dst)) - Date.parse(yearStart(src))) / 86_400_000;
  const moved = (d: Date | null) => d && new Date(`${addDays(iso(d), shift)}T00:00:00Z`);
  return db.$transaction(async (tx) => {
    const rows = await tx.displayImage.findMany({ where: { deletedAt: null, year: { in: [src, dst] } } });
    const taken = new Set(rows.filter((r) => r.year === dst).map((r) => r.slot));
    const data = rows.filter((r) => r.year === src && !taken.has(r.slot)).map((r) => ({
      year: dst, slot: r.slot, imageUrl: r.imageUrl, textAr: r.textAr, ordinal: r.ordinal, hidden: r.hidden, durationSec: r.durationSec,
      prayers: r.prayers, everyN: r.everyN, startsOn: moved(r.startsOn), endsOn: moved(r.endsOn), createdBy: actorId,
    }));
    await tx.displayImage.createMany({ data });
    const view = await tx.displayYear.findUnique({ where: { year: src } });
    if (view) await tx.displayYear.upsert({ where: { year: dst }, update: {}, create: { year: dst, perView: view.perView, durationSec: view.durationSec } });
    return { copied: data.length };
  });
}
