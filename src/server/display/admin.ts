import { DisplayAssetType, DisplayScreenKind, DisplaySlideKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { emitEvent } from "@/server/events";
import { verr } from "@/server/errors";
import { programName } from "@/i18n/ar/gamification";
import { PRAYERS, type PrayerAdjust } from "@/lib/display-schedule";
import { revealActiveToken, type RevealResult } from "./screens";
import { assertDisplayAdmin } from "./guard";
import { listSchedules, scheduleWarnings, todayPreview, type ScheduleRow } from "./schedules";

// ═══════════════ إدارة الشاشات (ش٣) ═══════════════
// مدير المنصّة يُنشئ الشاشات ويربط الرموز ويرتّب الشرائح ويرفع الصور والخلفيّات. لا حذف
// (التعطيل بـactive، والخلفيّة append-only). إنشاء الشاشة/الرمز وإلغاؤه في screens.ts.

export { assertDisplayAdmin };

/** يسترجع رمز الرابط للنسخ (§٩) — خلف حارس إدارة الشاشات. غير المخوَّل لا يحصل عليه. */
export async function revealScreenToken(actorUserId: string, screenId: string, db: PrismaClient = prisma): Promise<RevealResult> {
  await assertDisplayAdmin(actorUserId, db);
  return revealActiveToken(screenId, db);
}

/** يضبط التعديل اليدويّ بالدقائق لكل صلاة لشاشة (§١٠) — بين −١٢٠ و١٢٠. */
export async function setPrayerAdjust(actorUserId: string, screenId: string, adjust: PrayerAdjust, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorUserId, db);
  for (const p of PRAYERS) {
    const v = adjust[p];
    if (!Number.isInteger(v) || v < -120 || v > 120) throw verr("displayPrayerAdjustRange");
  }
  await db.displayScreen.update({ where: { id: screenId }, data: { adjFajr: adjust.FAJR, adjDhuhr: adjust.DHUHR, adjAsr: adjust.ASR, adjMaghrib: adjust.MAGHRIB, adjIsha: adjust.ISHA } });
}

const nextOrdinal = async (screenId: string, db: PrismaClient): Promise<number> => {
  const last = await db.displaySlide.findFirst({ where: { screenId }, orderBy: { ordinal: "desc" }, select: { ordinal: true } });
  return (last?.ordinal ?? -1) + 1;
};

export async function addProgramSlide(actorUserId: string, screenId: string, programId: string, durationSec: number | undefined, db: PrismaClient = prisma): Promise<{ id: string }> {
  await assertDisplayAdmin(actorUserId, db);
  if (!(await db.program.findUnique({ where: { id: programId }, select: { id: true } }))) throw verr("displayProgramNotFound");
  const row = await db.displaySlide.create({ data: { screenId, ordinal: await nextOrdinal(screenId, db), kind: DisplaySlideKind.PROGRAM, programId, ...(durationSec ? { durationSec } : {}) }, select: { id: true } });
  return row;
}

export async function addImageSlide(actorUserId: string, screenId: string, imageUrl: string, durationSec: number | undefined, db: PrismaClient = prisma): Promise<{ id: string }> {
  await assertDisplayAdmin(actorUserId, db);
  if (!imageUrl) throw verr("displayImageUrlRequired");
  return db.displaySlide.create({ data: { screenId, ordinal: await nextOrdinal(screenId, db), kind: DisplaySlideKind.IMAGE, imageUrl, ...(durationSec ? { durationSec } : {}) }, select: { id: true } });
}

export async function setSlide(actorUserId: string, slideId: string, patch: { durationSec?: number; active?: boolean }, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorUserId, db);
  const data: { durationSec?: number; active?: boolean } = {};
  if (patch.durationSec !== undefined) { if (!Number.isInteger(patch.durationSec) || patch.durationSec < 1) throw verr("displayDurationPositive"); data.durationSec = patch.durationSec; }
  if (patch.active !== undefined) data.active = patch.active;
  if (Object.keys(data).length === 0) return;
  await db.displaySlide.update({ where: { id: slideId }, data });
}

/** يرتّب شرائح شاشةٍ حسب ترتيب المعرّفات الممرَّر (ordinal = الفهرس). */
export async function reorderSlides(actorUserId: string, screenId: string, orderedIds: string[], db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorUserId, db);
  // updateMany بشرط (id + screenId) يمنع إعادة ترتيب شرائح شاشةٍ أخرى.
  await db.$transaction(orderedIds.map((id, i) => db.displaySlide.updateMany({ where: { id, screenId }, data: { ordinal: i } })));
}

/** يرفع خلفيّةً لنوع شاشة (append-only): يعطّل سابقتها المفعّلة ويُنشئ الجديدة مفعّلة. */
export async function addBackground(actorUserId: string, screenKind: DisplayScreenKind, assetUrl: string, assetType: DisplayAssetType, db: PrismaClient = prisma): Promise<{ id: string }> {
  await assertDisplayAdmin(actorUserId, db);
  if (!assetUrl) throw verr("displayAssetUrlRequired");
  return db.$transaction(async (tx) => {
    await tx.displayBackground.updateMany({ where: { screenKind, active: true }, data: { active: false } });
    const row = await tx.displayBackground.create({ data: { screenKind, assetUrl, assetType, active: true }, select: { id: true } });
    await emitEvent(tx, { type: "DISPLAY_BACKGROUND_SET", subjectType: "DisplayBackground", subjectId: row.id, actorId: actorUserId, payload: { screenKind } });
    return row;
  });
}

export interface GroupRow { id: string; nameAr: string; circleIds: string[]; minStudents: number }

export interface ScreenDetail {
  id: string; kind: DisplayScreenKind; nameAr: string; studentId: string | null; active: boolean; hasActiveToken: boolean;
  slides: { id: string; ordinal: number; kind: DisplaySlideKind; durationSec: number; programNameAr: string | null; imageUrl: string | null; groupNameAr: string | null; active: boolean }[];
  groups: GroupRow[];
  schedules: ScheduleRow[]; scheduleWarnings: string[]; schedulePreview: string[]; adjust: PrayerAdjust;
}

/** تفصيل شاشةٍ للمدير (الشرائح بأسماء البرامج والمجموعات، ووجود رمزٍ فعّال، والمواعيد). */
export async function getScreenDetail(screenId: string, db: PrismaClient = prisma): Promise<ScreenDetail | null> {
  const s = await db.displayScreen.findUnique({ where: { id: screenId } });
  if (!s) return null;
  const token = await db.displayScreenToken.findFirst({ where: { screenId, revokedAt: null }, select: { id: true } });
  const slides = await db.displaySlide.findMany({ where: { screenId }, orderBy: { ordinal: "asc" } });
  const progIds = [...new Set(slides.filter((x) => x.programId).map((x) => x.programId!))];
  const progs = progIds.length ? await db.program.findMany({ where: { id: { in: progIds } }, select: { id: true, key: true } }) : [];
  const keyById = new Map(progs.map((p) => [p.id, p.key]));
  const groups = await db.displayGroup.findMany({ where: { screenId, deletedAt: null }, select: { id: true, nameAr: true, circleIds: true, minStudents: true } });
  const groupNameById = new Map(groups.map((g) => [g.id, g.nameAr]));
  const [schedules, warnings, preview] = await Promise.all([listSchedules(screenId, db), scheduleWarnings(screenId, db), todayPreview(screenId, db)]);
  return {
    id: s.id, kind: s.kind, nameAr: s.nameAr, studentId: s.studentId, active: s.active, hasActiveToken: !!token,
    slides: slides.map((x) => ({ id: x.id, ordinal: x.ordinal, kind: x.kind, durationSec: x.durationSec, programNameAr: x.programId ? programName(keyById.get(x.programId) ?? "") : null, imageUrl: x.imageUrl, groupNameAr: x.groupId ? (groupNameById.get(x.groupId) ?? null) : null, active: x.active })),
    groups: groups.map((g) => ({ id: g.id, nameAr: g.nameAr, circleIds: g.circleIds, minStudents: g.minStudents })),
    schedules, scheduleWarnings: warnings, schedulePreview: preview,
    adjust: { FAJR: s.adjFajr, DHUHR: s.adjDhuhr, ASR: s.adjAsr, MAGHRIB: s.adjMaghrib, ISHA: s.adjIsha },
  };
}

/** البرامج (للقائمة المنسدلة في إضافة شريحة برنامج). */
export async function listProgramsForSlides(db: PrismaClient = prisma) {
  const progs = await db.program.findMany({ select: { id: true, key: true } });
  return progs.map((p) => ({ id: p.id, nameAr: programName(p.key) }));
}

/** الحلقات النشطة (للقائمة المنسدلة في إنشاء مجموعة عرض). */
export async function listCirclesForGroup(db: PrismaClient = prisma): Promise<{ id: string; nameAr: string }[]> {
  const rows = await db.circle.findMany({ where: { deletedAt: null }, select: { id: true, nameAr: true }, orderBy: { nameAr: "asc" } });
  return rows;
}

/** ينشئ مجموعة حلقاتٍ لشاشة (ج-١٤). */
export async function createGroup(actorUserId: string, screenId: string, nameAr: string, circleIds: string[], minStudents: number, db: PrismaClient = prisma): Promise<{ id: string }> {
  await assertDisplayAdmin(actorUserId, db);
  if (!nameAr.trim()) throw verr("displayGroupNameRequired");
  if (!Number.isInteger(minStudents) || minStudents < 1) throw verr("displayGroupMinStudentsPositive");
  return db.displayGroup.create({ data: { screenId, nameAr: nameAr.trim(), circleIds, minStudents }, select: { id: true } });
}

/** يُضيف شريحة GROUP تُشير إلى مجموعة حلقات. */
export async function addGroupSlide(actorUserId: string, screenId: string, groupId: string, durationSec: number | undefined, db: PrismaClient = prisma): Promise<{ id: string }> {
  await assertDisplayAdmin(actorUserId, db);
  const g = await db.displayGroup.findFirst({ where: { id: groupId, screenId, deletedAt: null }, select: { id: true } });
  if (!g) throw verr("displayGroupNotFound");
  return db.displaySlide.create({ data: { screenId, ordinal: await nextOrdinal(screenId, db), kind: DisplaySlideKind.GROUP, groupId, ...(durationSec ? { durationSec } : {}) }, select: { id: true } });
}

/** يحذف مجموعة حلقات ناعماً (append-only). */
export async function deleteGroup(actorUserId: string, groupId: string, db: PrismaClient = prisma): Promise<void> {
  await assertDisplayAdmin(actorUserId, db);
  await db.displayGroup.updateMany({ where: { id: groupId, deletedAt: null }, data: { deletedAt: new Date(), deletedById: actorUserId } });
}

/** بحثُ طلابٍ بالاسم (لربط شاشة البيت بالابن) — المفعّلون فقط، محدودٌ بعشرين. */
export async function searchStudents(query: string, db: PrismaClient = prisma): Promise<{ id: string; name: string }[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const rows = await db.student.findMany({
    where: { user: { isActive: true, nameAsInId: { contains: q } } },
    select: { id: true, user: { select: { nameAsInId: true } } },
    take: 20,
  });
  return rows.map((r) => ({ id: r.id, name: r.user.nameAsInId }));
}
