import { type Prisma, type PrismaClient, type QuranDay, type Role, MuddakirFaceState, ProgramKey } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { liveMarks, type QuranDayType } from "@/lib/muddakir";
import { expelIn } from "./enrollment";
import { aerr, verr } from "./errors";
import { assertStudentOrGuardian } from "./leave";
import { enrolledHafizIds, muddakirProgramId } from "./muddakir-profile";
import { PLATFORM_MANAGE_ROLES } from "./muddakir-staff";
import { activeSuspension } from "./quran-day-suspension";

// ═══════════════ «اليوم القرآنيّ» (المرحلة ٣): الاعتذار والإيقاف ═══════════════
//
// الأسباب والأعذار تقرؤها إدارة المنصّة وحدها وتبتّ فيها؛ ومدير البرنامج يطّلع على الأسماء والحال.
// الإيقاف لا يمسّ قيد الحافظ ولا سجلّه، وإنّما يُغلق شاشته ويُعفي أيّامه (quran-day-suspension).

type Db = PrismaClient | Prisma.TransactionClient;
const TEXT_MAX = 500;
const dateVal = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && isoOf(new Date(v)) === v;
const textOf = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > TEXT_MAX) throw verr("quranDayReasonRequired");
  return s;
};

export const isPlatformAdmin = (roles: readonly Role[]): boolean => roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r));
const assertPlatform = (roles: readonly Role[]) => { if (!isPlatformAdmin(roles)) throw aerr("notAuthorizedInMuddakir"); };

// ── من سيُوقَف عند الإغلاق ──

export interface ClosingRow { studentId: string; name: string; listener: string; /** له اعتذارٌ لم يُبتّ فيه. */ apologyPending: boolean }

/** من سُجّل له تسميعٌ في اليوم (علامةٌ لم يُتراجع عنها). */
async function heardIn(db: Db, dayId: string, studentIds?: string[]): Promise<Set<string>> {
  const rows = await db.quranDayEvent.findMany({ where: { dayId, ...(studentIds ? { studentId: { in: studentIds } } : {}) } });
  return new Set(liveMarks(rows.map((e) => ({ ...e, type: e.type as QuranDayType }))).map((e) => e.studentId));
}

/** من عليه موعدٌ تعويضيّ لم يوفِّه ولم يفته بعد. */
export const owedRows = (db: Db) => db.quranDaySuspension.findMany({ where: { decision: "RESTORED", makeupDate: { not: null }, makeupDayId: null } });

/**
 * المسندون إلى مسمّعٍ عامل ولم يُسمَّع لهم وليس لهم اعتذارٌ مقبول. في اليوم التعويضيّ يُسأل أصحاب الموعد
 * وحدهم، وفي غيره يُستثنى من موعده بعده. ولا يُسأل من لا محفوظ له: لا شيء يسمّعه.
 */
export async function closingList(db: Db, day: QuranDay): Promise<ClosingRow[]> {
  const date = makkahDayDate(day.openedAt);
  const [assigned, enrolled, heard, owed, stopped, suspensions] = await Promise.all([
    db.muddakirListening.findMany({ where: { endedAt: null } }), enrolledHafizIds(db), heardIn(db, day.id), owedRows(db),
    db.muddakirListener.findMany({ where: { stoppedAt: { not: null } }, select: { userId: true } }),
    db.quranDaySuspension.findMany({ where: { OR: [{ decision: null }, { dayId: day.id }] }, select: { studentId: true } }),
  ]);
  const off = new Set(stopped.map((l) => l.userId)), done = new Set(suspensions.map((x) => x.studentId));
  const dueBy = (id: string) => owed.some((o) => o.studentId === id && isoOf(o.makeupDate!) <= date);
  const dueLater = (id: string) => owed.some((o) => o.studentId === id && isoOf(o.makeupDate!) > date);
  const asked = assigned.filter(({ studentId: id, listenerUserId }) =>
    enrolled.has(id) && !heard.has(id) && !done.has(id) && !off.has(listenerUserId) && (day.makeup ? dueBy(id) : !dueLater(id)));
  const ids = asked.map((a) => a.studentId);
  const [students, listeners, memorized, apologies, frozen] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: asked.map((a) => a.listenerUserId) } }, select: { id: true, nameAsInId: true } }),
    db.muddakirFace.findMany({ where: { studentId: { in: ids }, state: { not: MuddakirFaceState.NEW } }, distinct: ["studentId"], select: { studentId: true } }),
    db.quranDayApology.findMany({ where: { studentId: { in: ids }, status: { not: "REJECTED" }, OR: [{ dayId: null }, { dayId: day.id }] }, select: { studentId: true, status: true } }),
    db.enrollment.findMany({ where: { studentId: { in: ids }, endedAt: null, suspendedAt: { not: null }, program: { key: ProgramKey.MUDDAKIR } }, select: { studentId: true } }),
  ]);
  const has = (list: { studentId: string }[], id: string) => list.some((x) => x.studentId === id);
  return students
    .filter((s) => has(memorized, s.id) && !has(frozen, s.id) && !has(apologies.filter((a) => a.status === "ACCEPTED"), s.id))
    .map((s) => {
      const by = asked.find((a) => a.studentId === s.id)!.listenerUserId;
      return { studentId: s.id, name: s.user.nameAsInId, listener: listeners.find((l) => l.id === by)?.nameAsInId ?? "", apologyPending: has(apologies, s.id) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** يوقف من في القائمة، ويُثبّت اعتذارات اليوم ومواعيده التعويضيّة. القائمة يجب أن تكون ممّا أكّده المدير. */
export async function suspendAbsent(tx: Prisma.TransactionClient, day: QuranDay, actorId: string, confirmed: readonly string[], now: Date): Promise<number> {
  const list = await closingList(tx, day);
  if (list.some((r) => !confirmed.includes(r.studentId))) throw verr("quranDayListChanged");
  const date = makkahDayDate(day.openedAt);
  const heard = await heardIn(tx, day.id);
  const owed = await owedRows(tx);
  const due = owed.filter((o) => isoOf(o.makeupDate!) <= date).map((o) => o.studentId);
  const absent = list.map((r) => r.studentId);
  await tx.quranDaySuspension.updateMany({
    where: { id: { in: owed.filter((o) => heard.has(o.studentId) || absent.includes(o.studentId)).map((o) => o.id) } }, data: { makeupDayId: day.id },
  });
  await tx.quranDayApology.updateMany({ where: { dayId: null, ...(day.makeup ? { studentId: { in: due } } : {}) }, data: { dayId: day.id } });
  await tx.quranDaySuspension.createMany({ data: absent.map((studentId) => ({ studentId, dayId: day.id, suspendedBy: actorId, suspendedAt: now })) });
  await tx.auditLog.createMany({ data: absent.map((id) => ({ action: "SUSPEND" as const, entity: "MuddakirProfile", entityId: id, actorId, label: "QURAN DAY ABSENT" })) });
  return absent.length;
}

/** وصل بعد الإغلاق تسميعٌ وقع قبله (انقطاع شبكة): حضر، فيُرفع إيقافه إن لم تبتّ الإدارة فيه. */
export async function liftIfHeard(tx: Prisma.TransactionClient, dayIds: string[], studentIds: string[], actorId: string): Promise<void> {
  const open = await tx.quranDaySuspension.findMany({ where: { decision: null, dayId: { in: dayIds }, studentId: { in: studentIds } } });
  for (const x of open) {
    if (!(await heardIn(tx, x.dayId, [x.studentId])).size) continue;
    await tx.quranDaySuspension.update({ where: { id: x.id }, data: { decision: "ATTENDED", decidedBy: actorId, decidedAt: new Date() } });
    await tx.auditLog.create({ data: { action: "RESUME", entity: "MuddakirProfile", entityId: x.studentId, actorId, label: "QURAN DAY ATTENDED" } });
  }
}

// ── الحافظ ووليّه ──

export interface MyQuranDay {
  studentId: string; name: string; self: boolean;
  suspension: { excuseSent: boolean; canWrite: boolean } | null;
  apology: { status: string } | null;
  canApologise: boolean;
  makeupDate: string | null;
}

/** ما يخصّ الحافظ نفسه، أو أبناء وليّ الأمر الملحقين بالمُدَّكِر. */
export async function myQuranDay(userId: string, db: PrismaClient = prisma): Promise<MyQuranDay[]> {
  const links = await db.guardianLink.findMany({ where: { guardianId: userId, status: "ACTIVE" }, select: { studentId: true } });
  const enrolled = await enrolledHafizIds(db);
  const students = (await db.student.findMany({
    where: { deletedAt: null, OR: [{ userId }, { id: { in: links.map((l) => l.studentId) } }] }, select: { id: true, userId: true, user: { select: { nameAsInId: true, authId: true } } },
  })).filter((s) => enrolled.has(s.id));
  if (!students.length) return [];
  const mine = { studentId: { in: students.map((s) => s.id) } };
  const [suspensions, apologies, owed, open] = await Promise.all([
    db.quranDaySuspension.findMany({ where: { ...mine, decision: null } }),
    db.quranDayApology.findMany({ where: { ...mine, dayId: null }, orderBy: { submittedAt: "desc" } }),
    owedRows(db), db.quranDay.findFirst({ where: { closedAt: null }, select: { id: true } }),
  ]);
  return students.map((s) => {
    const x = suspensions.find((r) => r.studentId === s.id), a = apologies.find((r) => r.studentId === s.id), self = s.userId === userId;
    return {
      studentId: s.id, name: s.user.nameAsInId, self,
      suspension: x ? { excuseSent: !!x.excuseAt, canWrite: !x.excuseAt && (self || !s.user.authId) } : null,
      apology: a ? { status: a.status } : null,
      canApologise: !x && !open && (!a || a.status === "REJECTED"),
      makeupDate: owed.find((o) => o.studentId === s.id)?.makeupDate?.toISOString().slice(0, 10) ?? null,
    };
  });
}

/** اعتذارٌ يسبق اليوم: من الحافظ أو وليّه. */
export async function apologise(userId: string, studentId: string, reason: unknown, db: PrismaClient = prisma): Promise<void> {
  await assertStudentOrGuardian(userId, studentId, db);
  const text = textOf(reason);
  if (!(await enrolledHafizIds(db)).has(studentId)) throw verr("hafizNotEnrolledInMuddakir");
  if (await activeSuspension(db, studentId)) throw verr("hafizSuspended");
  if (await db.quranDay.findFirst({ where: { closedAt: null }, select: { id: true } })) throw verr("quranDayOpenNow");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`; // ضغطتان معاً: الثانية ترى الأولى
    if (await tx.quranDayApology.findFirst({ where: { studentId, dayId: null, status: { not: "REJECTED" } }, select: { id: true } })) throw verr("quranDayApologyExists");
    await tx.quranDayApology.create({ data: { studentId, reason: text, submittedBy: userId } });
  });
}

/** عذر الموقوف: يكتبه بنفسه، ومن لا حساب له يكتبه وليّه. */
export async function sendExcuse(userId: string, studentId: string, excuse: unknown, db: PrismaClient = prisma): Promise<void> {
  await assertStudentOrGuardian(userId, studentId, db);
  const text = textOf(excuse);
  const s = await db.student.findUniqueOrThrow({ where: { id: studentId }, select: { userId: true, user: { select: { authId: true } } } });
  if (s.userId !== userId && s.user.authId) throw aerr("quranDayExcuseByGuardian");
  const r = await db.quranDaySuspension.updateMany({ where: { studentId, decision: null, excuseAt: null }, data: { excuse: text, excuseBy: userId, excuseAt: new Date() } });
  if (!r.count) throw verr((await activeSuspension(db, studentId)) ? "quranDayDecided" : "quranDayNotSuspended");
}

// ── الإدارة ──

export interface AbsenceView {
  /** إدارة المنصّة: تقرأ الأعذار وتبتّ. وإلّا فالنصوص null. */
  admin: boolean;
  apologies: { id: string; name: string; status: string; byGuardian: boolean; at: string; reason: string | null }[];
  suspended: { id: string; name: string; at: string; hasExcuse: boolean; byGuardian: boolean; excuse: string | null; /** اعتذاره قبل اليوم ولم يُقبل. */ apology: string | null }[];
  owed: { id: string; name: string; makeupDate: string }[];
  decided: { id: string; name: string; decision: string; at: string; makeupDate: string | null; reason: string | null }[];
}

export async function absenceView(roles: readonly Role[], db: PrismaClient = prisma): Promise<AbsenceView> {
  const admin = isPlatformAdmin(roles);
  const [all, suspensions, enrolled] = await Promise.all([
    db.quranDayApology.findMany({ orderBy: { submittedAt: "desc" } }),
    db.quranDaySuspension.findMany({ orderBy: { suspendedAt: "desc" } }), enrolledHafizIds(db),
  ]);
  const apologies = all.filter((a) => !a.dayId);
  const students = await db.student.findMany({ where: { id: { in: [...apologies, ...suspensions].map((x) => x.studentId) } }, select: { id: true, userId: true, user: { select: { nameAsInId: true } } } });
  const of = new Map(students.map((s) => [s.id, s]));
  const name = (id: string) => of.get(id)?.user.nameAsInId ?? "";
  const byGuardian = (id: string, by: string | null) => !!by && by !== of.get(id)?.userId;
  const active = suspensions.filter((x) => !x.decision && enrolled.has(x.studentId));
  return {
    admin,
    apologies: apologies.filter((a) => enrolled.has(a.studentId)).map((a) => ({ id: a.id, name: name(a.studentId), status: a.status, byGuardian: byGuardian(a.studentId, a.submittedBy), at: a.submittedAt.toISOString(), reason: admin ? a.reason : null })),
    suspended: active.map((x) => ({ id: x.id, name: name(x.studentId), at: x.suspendedAt.toISOString(), hasExcuse: !!x.excuseAt, byGuardian: byGuardian(x.studentId, x.excuseBy), excuse: admin ? x.excuse : null, apology: admin ? all.find((a) => a.studentId === x.studentId && a.dayId === x.dayId)?.reason ?? null : null })),
    owed: suspensions.filter((x) => x.decision === "RESTORED" && x.makeupDate && !x.makeupDayId && enrolled.has(x.studentId)).map((x) => ({ id: x.id, name: name(x.studentId), makeupDate: isoOf(x.makeupDate!) })),
    decided: suspensions.filter((x) => x.decision).slice(0, 50).map((x) => ({ id: x.id, name: name(x.studentId), decision: x.decision!, at: x.decidedAt!.toISOString(), makeupDate: x.makeupDate && isoOf(x.makeupDate), reason: x.reason })),
  };
}

export async function decideApology(actor: { id: string; roles: Role[] }, id: string, accept: boolean, db: PrismaClient = prisma): Promise<void> {
  assertPlatform(actor.roles);
  const status = accept ? "ACCEPTED" : "REJECTED";
  await db.$transaction(async (tx) => {
    const r = await tx.quranDayApology.updateMany({ where: { id, status: "PENDING", dayId: null }, data: { status, decidedBy: actor.id, decidedAt: new Date() } });
    if (!r.count) throw verr("quranDayDecided");
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "QuranDayApology", entityId: id, actorId: actor.id, label: status } });
  });
}

/** «إعادته» بموعدٍ تعويضيّ. */
export async function restoreHafiz(actor: { id: string; roles: Role[] }, id: string, makeupDate: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  assertPlatform(actor.roles);
  if (!isDay(makeupDate) || makeupDate < makkahDayDate(now)) throw verr("quranDayMakeupDate");
  await db.$transaction(async (tx) => {
    const r = await tx.quranDaySuspension.updateMany({ where: { id, decision: null }, data: { decision: "RESTORED", decidedBy: actor.id, decidedAt: now, makeupDate: dateVal(makeupDate) } });
    if (!r.count) throw verr("quranDayDecided");
    const { studentId } = await tx.quranDaySuspension.findUniqueOrThrow({ where: { id } });
    await tx.auditLog.create({ data: { action: "RESUME", entity: "MuddakirProfile", entityId: studentId, actorId: actor.id, label: `QURAN DAY MAKEUP ${makeupDate}` } });
  });
}

/** «فصله» من البرنامج مع السبب. سجلّه باقٍ. */
export async function expelHafiz(actor: { id: string; roles: Role[] }, id: string, reason: unknown, db: PrismaClient = prisma): Promise<void> {
  assertPlatform(actor.roles);
  const text = textOf(reason);
  await db.$transaction(async (tx) => {
    const r = await tx.quranDaySuspension.updateMany({ where: { id, decision: null }, data: { decision: "EXPELLED", decidedBy: actor.id, decidedAt: new Date(), reason: text } });
    if (!r.count) throw verr("quranDayDecided");
    const { studentId } = await tx.quranDaySuspension.findUniqueOrThrow({ where: { id } });
    if (!(await enrolledHafizIds(tx)).has(studentId)) throw verr("hafizNotEnrolledInMuddakir");
    await expelIn(tx, actor.id, studentId, text, await muddakirProgramId(tx));
  });
}
