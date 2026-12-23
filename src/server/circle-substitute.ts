/**
 * توكيل معلّم بديل: معلّم الحلقة (أو الإدارة) يوكّل معلّم حلقةٍ أخرى على حلقته، من يومٍ إلى يوم.
 *
 * الصلاحية تُشتقّ عند كلّ طلب، فلا مهمّةٌ دوريّةٌ تُنهيها: لا بدّ أن يقع **اليوم بتوقيت مكّة** داخل
 * المدّة، وأن يقع **اليوم المرصود** داخلها أيضاً، وألّا يكون التوكيل ملغى، وأن يبقى البديل نشطاً
 * والأصيل معلّماً للحلقة. وهي للحضور والتسميع ورفع اليوم وحدها: لا يراها إلا الحرّاس الذين
 * يمرّرون اليوم المرصود (assertCanRecordCircle وassertTeachesStudent وassertCanRecordListening…).
 */
import { Role, type Prisma, type PrismaClient } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { aerr, verr } from "./errors";

type Db = PrismaClient | Prisma.TransactionClient;

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const day = (s: string): Date => new Date(`${s}T00:00:00Z`);
const MAX_DAYS = 366; // أطولُ من سنةٍ ⟵ خطأ كتابةٍ في السنة غالباً
const TEACHES = { some: { endedAt: null, circle: { deletedAt: null } } };
const isManager = (roles: Role[]) => roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER);

export interface SubstitutePeriod { startsOn: string; endsOn: string }

/** توكيلات البديل السارية اليوم (بمكّة). */
async function activeFor(substituteId: string, where: Prisma.CircleSubstituteWhereInput, db: Db, now: Date) {
  const today = day(makkahDayDate(now));
  const rows = await db.circleSubstitute.findMany({
    where: { ...where, substituteId, cancelledAt: null, AND: [{ startsOn: { lte: today }, endsOn: { gte: today } }] },
    orderBy: { startsOn: "asc" },
  });
  if (!rows.length) return [];
  const [sub, links] = await Promise.all([
    db.user.findFirst({ where: { id: substituteId, isActive: true, deletedAt: null, roles: { has: Role.TEACHER } }, select: { id: true } }),
    db.circleTeacher.findMany({
      where: { endedAt: null, circle: { deletedAt: null }, OR: rows.map((r) => ({ circleId: r.circleId, teacherId: r.teacherId })) },
      select: { circleId: true, circle: { select: { nameAr: true } }, teacher: { select: { nameAsInId: true } } },
    }),
  ]);
  if (!sub) return [];
  return rows.flatMap((row) => {
    const link = links.find((l) => l.circleId === row.circleId);
    return link ? [{ ...row, circleName: link.circle.nameAr, teacherName: link.teacher.nameAsInId }] : [];
  });
}

/** هل يرصد هذا البديلُ هذه الحلقة، الآن، لليوم `date`؟ */
export async function canSubstitute(actorId: string, circleId: string, date: string | Date, db: Db = prisma, now: Date = new Date()): Promise<boolean> {
  const target = day(typeof date === "string" ? date.slice(0, 10) : makkahDayDate(date));
  if (Number.isNaN(target.getTime())) return false;
  return (await activeFor(actorId, { circleId, startsOn: { lte: target }, endsOn: { gte: target } }, db, now)).length > 0;
}

/** حلقات البديل السارية اليوم، بمدّة كلٍّ واسم معلّمها. */
export async function listSubstituteCircles(actorId: string, db: Db = prisma, now: Date = new Date()) {
  return (await activeFor(actorId, {}, db, now)).map((r) => ({
    id: r.circleId, nameAr: r.circleName,
    substitute: { startsOn: iso(r.startsOn), endsOn: iso(r.endsOn), teacherName: r.teacherName },
  }));
}

// ─────────── الإدارة ───────────

async function actorOf(actorId: string, db: Db) {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  return actor;
}

export interface SubstituteInput { circleId: unknown; substituteId: unknown; startsOn: unknown; endsOn: unknown }

export async function createSubstitute(actorId: string, input: SubstituteInput, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ id: string }> {
  const { circleId, substituteId, startsOn, endsOn } = input;
  if (typeof circleId !== "string" || !circleId) throw verr("subCircleRequired");
  if (typeof substituteId !== "string" || !substituteId) throw verr("subTeacherRequired");
  const valid = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(day(v).getTime()) && iso(day(v)) === v;
  if (!valid(startsOn) || !valid(endsOn)) throw verr("subDatesRequired");
  if (endsOn < startsOn) throw verr("subEndBeforeStart");
  if (startsOn < makkahDayDate(now)) throw verr("subStartPast");
  if ((day(endsOn).getTime() - day(startsOn).getTime()) / 86_400_000 >= MAX_DAYS) throw verr("subTooLong");

  const { roles } = await actorOf(actorId, db);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Circle" WHERE "id" = ${circleId} FOR UPDATE`; // توكيلان متزامنان لا يتداخلان
    const teachers = await tx.circleTeacher.findMany({
      where: { circleId, endedAt: null, circle: { deletedAt: null } }, orderBy: { startedAt: "asc" },
      select: { teacherId: true, circle: { select: { nameAr: true } } },
    });
    // البديل ليس في هذه القائمة، فلا يوكّل غيره.
    const owner = teachers.find((t) => t.teacherId === actorId) ?? (isManager(roles) ? teachers[0] : undefined);
    if (!owner) throw isManager(roles) ? verr("subCircleNoTeacher") : aerr("subOwnCirclesOnly");
    const sub = await tx.user.findFirst({
      where: { id: substituteId, isActive: true, deletedAt: null, roles: { has: Role.TEACHER }, teaching: TEACHES }, select: { nameAsInId: true },
    });
    if (!sub || teachers.some((t) => t.teacherId === substituteId)) throw verr("subTeacherInvalid");
    const clash = await tx.circleSubstitute.findFirst({
      where: { circleId, cancelledAt: null, startsOn: { lte: day(endsOn) }, endsOn: { gte: day(startsOn) } }, select: { id: true },
    });
    if (clash) throw verr("subOverlap");
    const row = await tx.circleSubstitute.create({
      data: { circleId, teacherId: owner.teacherId, substituteId, startsOn: day(startsOn), endsOn: day(endsOn), createdBy: actorId },
    });
    await tx.auditLog.create({
      data: { action: "CREATE", entity: "CircleSubstitute", entityId: row.id, actorId, label: `${owner.circle.nameAr} ⟵ ${sub.nameAsInId} ${startsOn}→${endsOn}` },
    });
    return { id: row.id };
  });
}

/** يُلغيه معلّم الحلقة أو الإدارة. يسري فوراً، ويُشعَر البديل. */
export async function cancelSubstitute(actorId: string, id: string, db: PrismaClient = prisma): Promise<void> {
  const { roles } = await actorOf(actorId, db);
  await db.$transaction(async (tx) => {
    const row = await tx.circleSubstitute.findUnique({ where: { id }, select: { circleId: true, cancelledAt: true } });
    if (!row) throw verr("subNotFound");
    const owns = await tx.circleTeacher.findFirst({ where: { circleId: row.circleId, teacherId: actorId, endedAt: null }, select: { circleId: true } });
    if (!owns && !isManager(roles)) throw aerr("subOwnCirclesOnly");
    if (row.cancelledAt) return;
    await tx.circleSubstitute.update({ where: { id }, data: { cancelledAt: new Date(), cancelledBy: actorId, seenAt: null } });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "CircleSubstitute", entityId: id, actorId, label: "إلغاء التوكيل" } });
  });
}

/** البديل علم بالإشعار. لا أثر له على إشعارات غيره. */
export async function markSubstituteSeen(actorId: string, id: string, db: PrismaClient = prisma): Promise<void> {
  await db.circleSubstitute.updateMany({ where: { id, substituteId: actorId, seenAt: null }, data: { seenAt: new Date() } });
}

export interface SubstituteRow extends SubstitutePeriod {
  id: string; circleName: string; teacherName: string; substituteName: string; createdByName: string;
  state: "upcoming" | "active" | "ended" | "cancelled";
  seen: boolean;
}
export interface SubstitutePage {
  /** حلقاتٌ يوكّل عليها: حلقات المعلّم، أو كلّها للإدارة. */
  circles: { id: string; nameAr: string; teacherIds: string[] }[];
  /** معلّمو الحلقات النشطون. */
  teachers: { id: string; name: string; circles: string[] }[];
  /** ما وُكِّل على حلقاتي (وللإدارة كلّه). */
  given: SubstituteRow[];
  /** ما وُكِّلتُ عليه. */
  received: SubstituteRow[];
}

const RECENT = 60;

async function rowsOf(where: Prisma.CircleSubstituteWhereInput, today: string, db: Db): Promise<SubstituteRow[]> {
  const rows = await db.circleSubstitute.findMany({ where, orderBy: [{ endsOn: "desc" }, { createdAt: "desc" }], take: RECENT });
  if (!rows.length) return [];
  const [users, circles] = await Promise.all([
    db.user.findMany({ where: { id: { in: rows.flatMap((r) => [r.teacherId, r.substituteId, r.createdBy]) } }, select: { id: true, nameAsInId: true } }),
    db.circle.findMany({ where: { id: { in: rows.map((r) => r.circleId) } }, select: { id: true, nameAr: true } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.nameAsInId]));
  const circle = new Map(circles.map((c) => [c.id, c.nameAr]));
  return rows.map((r) => {
    const startsOn = iso(r.startsOn), endsOn = iso(r.endsOn);
    return {
      id: r.id, startsOn, endsOn, circleName: circle.get(r.circleId) ?? "—",
      teacherName: name.get(r.teacherId) ?? "—", substituteName: name.get(r.substituteId) ?? "—", createdByName: name.get(r.createdBy) ?? "—",
      state: r.cancelledAt ? "cancelled" : today < startsOn ? "upcoming" : today > endsOn ? "ended" : "active",
      seen: r.seenAt !== null,
    };
  });
}

/** إشعارات البديل: توكيلٌ جديدٌ لم ينتهِ، أو إلغاءٌ، ولم يعلم به بعد. */
export async function listSubstituteNotices(actorId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<SubstituteRow[]> {
  const today = makkahDayDate(now);
  return rowsOf({ substituteId: actorId, seenAt: null, endsOn: { gte: day(today) } }, today, db);
}

export async function getSubstitutePage(actorId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<SubstitutePage> {
  const { roles } = await actorOf(actorId, db);
  const today = makkahDayDate(now);
  const manager = isManager(roles);
  const mine = { some: { endedAt: null, ...(manager ? {} : { teacherId: actorId }) } };
  const circles = await db.circle.findMany({
    where: { deletedAt: null, teachers: mine }, orderBy: { nameAr: "asc" },
    select: { id: true, nameAr: true, teachers: { where: { endedAt: null }, select: { teacherId: true } } },
  });
  const [teachers, given, received] = await Promise.all([
    db.user.findMany({
      where: { isActive: true, deletedAt: null, roles: { has: Role.TEACHER }, teaching: TEACHES }, orderBy: { nameAsInId: "asc" },
      select: { id: true, nameAsInId: true, teaching: { where: { endedAt: null, circle: { deletedAt: null } }, select: { circle: { select: { nameAr: true } } } } },
    }),
    rowsOf(manager ? {} : { circleId: { in: circles.map((c) => c.id) } }, today, db),
    rowsOf({ substituteId: actorId }, today, db),
  ]);
  return {
    circles: circles.map((c) => ({ id: c.id, nameAr: c.nameAr, teacherIds: c.teachers.map((t) => t.teacherId) })),
    teachers: teachers.map((u) => ({ id: u.id, name: u.nameAsInId, circles: u.teaching.map((t) => t.circle.nameAr) })),
    given, received,
  };
}

/** اسم البديل الذي رفع كلّ «حلقة:يوم» بالإنابة. الرافع = المعتمِد، وإلّا فمن رصد الحضور. */
export async function substituteUploads(circleIds: string[], from: Date, to: Date, approvers: ReadonlyMap<string, string | null>, db: Db = prisma): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const subs = await db.circleSubstitute.findMany({
    where: { circleId: { in: circleIds }, startsOn: { lte: to }, endsOn: { gte: from } },
    select: { circleId: true, substituteId: true, startsOn: true, endsOn: true },
  });
  if (!subs.length) return out;
  const ids = [...new Set(subs.map((s) => s.substituteId))];
  const [marks, users] = await Promise.all([
    db.attendance.findMany({
      where: { circleId: { in: circleIds }, date: { gte: from, lte: to }, recordedBy: { in: ids } },
      distinct: ["circleId", "date", "recordedBy"], select: { circleId: true, date: true, recordedBy: true },
    }),
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, nameAsInId: true } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.nameAsInId]));
  const put = (circleId: string, date: string, by: string) => {
    if (subs.some((s) => s.circleId === circleId && s.substituteId === by && iso(s.startsOn) <= date && iso(s.endsOn) >= date)) out.set(`${circleId}:${date}`, name.get(by) ?? "—");
  };
  for (const m of marks) if (!approvers.get(`${m.circleId}:${iso(m.date)}`)) put(m.circleId, iso(m.date), m.recordedBy);
  for (const [key, by] of approvers) if (by) { const [circleId, date] = key.split(":"); put(circleId, date, by); }
  return out;
}
