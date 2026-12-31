/**
 * الإنابة المؤقّتة لمشرفي مُدَّكِر: مدير البرنامج أو الإداريّ يوزّع حفّاظ مشرفٍ غائب على نائبٍ أو أكثر، من يومٍ إلى يوم.
 *
 * تُشتقّ عند كلّ طلب، فلا مهمّةٌ دوريّةٌ تُنهيها: لا بدّ أن يقع اليوم بمكّة داخل المدّة، وألّا تكون ملغاة، وأن
 * يبقى الحافظ عند المشرف الغائب نفسه، وأن يبقى النائب مشرفاً أو إداريّاً. ولا تمسّ MuddakirSupervision: المشرف الأصليّ
 * باقٍ، ولا تُحسب على النائب في الحدّ الأقصى. وللنائب التسميع والأخطاء والحضور وتأكيد الأسبوع وحدها.
 */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { listFollowers } from "./muddakir-enrollment";
import { managersToTell, notify, type NoticeData } from "./muddakir-notice";
import { enrolledHafizIds } from "./muddakir-profile";
import { actsAsAdmin } from "./muddakir-staff";

type Db = PrismaClient | Prisma.TransactionClient;

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const day = (s: string): Date => new Date(`${s}T00:00:00Z`);
const MAX_DAYS = 366; // أطولُ من سنةٍ ⟵ خطأ كتابةٍ في السنة غالباً

// ─────────── المدير ───────────

export interface DeputyInput { absentId?: unknown; startsOn?: unknown; endsOn?: unknown; items?: unknown }

const validDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(day(v).getTime()) && iso(day(v)) === v;

export async function createDeputies(actorId: string, input: DeputyInput, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ id: string }> {
  const { absentId, startsOn, endsOn } = input;
  if (typeof absentId !== "string" || !absentId) throw verr("depAbsentRequired");
  if (!validDay(startsOn) || !validDay(endsOn)) throw verr("subDatesRequired");
  if (endsOn < startsOn) throw verr("subEndBeforeStart");
  if (startsOn < makkahDayDate(now)) throw verr("subStartPast");
  if ((day(endsOn).getTime() - day(startsOn).getTime()) / 86_400_000 >= MAX_DAYS) throw verr("subTooLong");
  const items = (Array.isArray(input.items) ? input.items : []) as { studentId?: unknown; deputyId?: unknown }[];
  const pairs = new Map<string, string>();
  for (const x of items) if (typeof x?.studentId === "string" && typeof x.deputyId === "string" && x.deputyId) pairs.set(x.studentId, x.deputyId);
  if (!pairs.size) throw verr("depPickOne");
  const deputies = [...new Set(pairs.values())], students = [...pairs.keys()];
  const supervisors = await listFollowers(db);
  if (deputies.some((id) => id === absentId || !supervisors.some((s) => s.id === id))) throw verr("depInvalid");

  const during = { cancelledAt: null, startsOn: { lte: day(endsOn) }, endsOn: { gte: day(startsOn) } };
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('muddakir-deputy')::bigint)`; // إنابتان متزامنتان لا تتداخلان
    const [held, enrolled, himself] = await Promise.all([
      tx.muddakirSupervision.count({ where: { supervisorId: absentId, endedAt: null, studentId: { in: students } } }),
      enrolledHafizIds(tx),
      tx.student.findMany({ where: { id: { in: students } }, select: { id: true, userId: true } }),
    ]);
    if (held !== students.length || students.some((id) => !enrolled.has(id))) throw verr("depHafizNotHis");
    if (himself.some((s) => pairs.get(s.id) === s.userId)) throw verr("depHimself"); // لا يسمّع الحافظ لنفسه
    if (await tx.muddakirDeputy.count({ where: { ...during, studentId: { in: students } } })) throw verr("depOverlap");
    if (await tx.muddakirDeputy.count({ where: { ...during, OR: [{ absentId: { in: deputies } }, { deputyId: absentId }] } })) throw verr("depAbsentToo");
    const batchId = randomUUID();
    await tx.muddakirDeputy.createMany({ data: [...pairs].map(([studentId, deputyId]) => ({ batchId, absentId, deputyId, studentId, startsOn: day(startsOn), endsOn: day(endsOn), createdBy: actorId })) });
    for (const [studentId, deputyId] of pairs)
      await emitEvent(tx, { type: "MUDDAKIR_DEPUTY_SET", subjectType: "Student", subjectId: studentId, actorId, payload: { batchId, absentId, deputyId, startsOn, endsOn } });
    await tellManager(tx, actorId, "DEPUTY_SET", { fromId: absentId, day: startsOn, until: endsOn, count: pairs.size });
    return { id: batchId };
  });
}

/** يُنهيها المدير قبل وقتها: كلّها، أو نائباً واحداً منها. ويُشعَر النائب والحافظ. */
export async function cancelDeputies(actorId: string, input: { id?: unknown; deputyId?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (typeof input.id !== "string" || !input.id) throw verr("idRequired");
  const where = { batchId: input.id, ...(typeof input.deputyId === "string" ? { deputyId: input.deputyId } : {}) };
  await db.$transaction(async (tx) => {
    const all = await tx.muddakirDeputy.findMany({ where });
    if (!all.length) throw verr("depNotFound");
    const rows = all.filter((r) => !r.cancelledAt && iso(r.endsOn) >= makkahDayDate(now)); // ما انتهى لا يُعاد كتابته
    await tx.muddakirDeputy.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { cancelledAt: now, cancelledBy: actorId, deputySeenAt: null, hafizSeenAt: null } });
    for (const r of rows) await emitEvent(tx, { type: "MUDDAKIR_DEPUTY_CANCELLED", subjectType: "Student", subjectId: r.studentId, actorId, payload: { batchId: r.batchId, deputyId: r.deputyId } });
    if (rows.length) await tellManager(tx, actorId, "DEPUTY_ENDED", { fromId: rows[0]!.absentId, count: rows.length });
  });
}

/** ما يفعله الإداريّ يُعلم به مدير البرنامج (§٢٢). */
async function tellManager(tx: Prisma.TransactionClient, actorId: string, kind: "DEPUTY_SET" | "DEPUTY_ENDED", data: NoticeData): Promise<void> {
  if (!(await actsAsAdmin(tx, actorId))) return;
  await notify(tx, await managersToTell(tx), kind, null, { byId: actorId, ...data });
}

export type DeputyState = "active" | "upcoming" | "ended" | "cancelled";
export interface DeputyRow {
  id: string; absentName: string; from: string; to: string; createdByName: string;
  deputies: { id: string; name: string; hafiz: string[]; state: DeputyState }[];
}
export interface DeputyPage {
  /** المشرفون وحفّاظ كلٍّ. النائب أيّ مشرفٍ غير الغائب. */
  supervisors: { id: string; name: string; hafiz: { studentId: string; name: string }[] }[];
  rows: DeputyRow[];
}

const RECENT = 400;
const stateOf = (r: { cancelledAt: Date | null; startsOn: Date; endsOn: Date }, today: string): DeputyState =>
  r.cancelledAt ? "cancelled" : today < iso(r.startsOn) ? "upcoming" : today > iso(r.endsOn) ? "ended" : "active";

async function namesFor(db: Db, userIds: string[], studentIds: string[]) {
  const [users, students] = await Promise.all([
    db.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, nameAsInId: true } }),
    db.student.findMany({ where: { id: { in: [...new Set(studentIds)] } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
  ]);
  const user = new Map(users.map((u) => [u.id, u.nameAsInId])), student = new Map(students.map((s) => [s.id, s.user.nameAsInId]));
  return { user: (id: string) => user.get(id) ?? "—", student: (id: string) => student.get(id) ?? "—" };
}

export async function deputyPage(db: PrismaClient = prisma, now: Date = new Date()): Promise<DeputyPage> {
  const today = makkahDayDate(now);
  const [supervisors, links, enrolled, rows] = await Promise.all([
    listFollowers(db), db.muddakirSupervision.findMany({ where: { endedAt: null }, select: { studentId: true, supervisorId: true } }), enrolledHafizIds(db),
    db.muddakirDeputy.findMany({ orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }], take: RECENT }),
  ]);
  const held = links.filter((l) => enrolled.has(l.studentId));
  const name = await namesFor(db, rows.flatMap((r) => [r.absentId, r.deputyId, r.createdBy]), [...held, ...rows].map((r) => r.studentId));
  const out = new Map<string, DeputyRow>();
  for (const r of rows) {
    const b = out.get(r.batchId) ?? { id: r.batchId, absentName: name.user(r.absentId), from: iso(r.startsOn), to: iso(r.endsOn), createdByName: name.user(r.createdBy), deputies: [] };
    out.set(r.batchId, b);
    let d = b.deputies.find((x) => x.id === r.deputyId);
    if (!d) b.deputies.push((d = { id: r.deputyId, name: name.user(r.deputyId), hafiz: [], state: stateOf(r, today) }));
    d.hafiz.push(name.student(r.studentId));
  }
  return {
    supervisors: supervisors.map((s) => ({
      id: s.id, name: s.name,
      hafiz: held.filter((l) => l.supervisorId === s.id).map((l) => ({ studentId: l.studentId, name: name.student(l.studentId) })).sort((a, b) => a.name.localeCompare(b.name, "ar")),
    })),
    rows: [...out.values()],
  };
}

/** الإنابات السارية والقادمة، لعدد التبويب. */
export async function countDeputies(db: PrismaClient = prisma, now: Date = new Date()): Promise<number> {
  return (await db.muddakirDeputy.groupBy({ by: ["batchId"], where: { cancelledAt: null, endsOn: { gte: day(makkahDayDate(now)) } } })).length;
}

// ─────────── الإشعار ───────────

export interface DeputyNotice {
  id: string; side: "deputy" | "hafiz"; cancelled: boolean; from: string; to: string;
  absentName: string; deputyName: string;
  /** حفّاظ النائب. فارغٌ عند الحافظ. */
  hafiz: string[];
}

/** إشعارات صاحب الحساب، نائباً كان أو حافظاً، إلى أن يضغط «علمت» أو تنتهي المدّة. */
export async function deputyNotices(userId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<DeputyNotice[]> {
  const live = { endsOn: { gte: day(makkahDayDate(now)) } };
  const me = await db.student.findUnique({ where: { userId }, select: { id: true } });
  const [asDeputy, asHafiz] = await Promise.all([
    db.muddakirDeputy.findMany({ where: { ...live, deputyId: userId, deputySeenAt: null }, orderBy: { createdAt: "asc" } }),
    me ? db.muddakirDeputy.findMany({ where: { ...live, studentId: me.id, hafizSeenAt: null }, orderBy: { createdAt: "asc" } }) : [],
  ]);
  const all = [...asDeputy, ...asHafiz];
  if (!all.length) return [];
  const name = await namesFor(db, all.flatMap((r) => [r.absentId, r.deputyId]), asDeputy.map((r) => r.studentId));
  const out = new Map<string, DeputyNotice>();
  const add = (r: (typeof all)[number], side: DeputyNotice["side"]) => {
    const key = `${side}:${r.batchId}`;
    const n = out.get(key) ?? { id: r.batchId, side, cancelled: !!r.cancelledAt, from: iso(r.startsOn), to: iso(r.endsOn), absentName: name.user(r.absentId), deputyName: name.user(r.deputyId), hafiz: [] };
    if (side === "deputy") n.hafiz.push(name.student(r.studentId));
    out.set(key, n);
  };
  asDeputy.forEach((r) => add(r, "deputy"));
  asHafiz.forEach((r) => add(r, "hafiz"));
  return [...out.values()];
}

/** «علمت». لا أثر له على إشعار غيره. */
export async function seeDeputyNotice(userId: string, id: unknown, db: PrismaClient = prisma): Promise<void> {
  if (typeof id !== "string" || !id) throw verr("idRequired");
  const me = await db.student.findUnique({ where: { userId }, select: { id: true } });
  const deputySeenAt = new Date();
  await db.muddakirDeputy.updateMany({ where: { batchId: id, deputyId: userId, deputySeenAt: null }, data: { deputySeenAt } });
  if (me) await db.muddakirDeputy.updateMany({ where: { batchId: id, studentId: me.id, hafizSeenAt: null }, data: { hafizSeenAt: deputySeenAt } });
}
