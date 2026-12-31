import { type Prisma, type PrismaClient, type QuranDay, type Role, MuddakirFaceState } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { liveMarks, type QuranDayType } from "@/lib/muddakir";
import { aerr, verr } from "./errors";
import type { meetingAbsences } from "./muddakir-meeting-absence";
import { moveToListener } from "./muddakir-listeners";
import { managersToTell, notify, platformIds } from "./muddakir-notice";
import { hasadHistory, type HasadHistory } from "./muddakir-pledge";
import { activeHafizIds, enrolledHafizIds } from "./muddakir-profile";
import { PLATFORM_MANAGE_ROLES } from "./muddakir-staff";
import { chargeAbsent, refundAbsent } from "./points-quran-day";
import { quranDayRecords, type RecordSummary } from "./quran-day-record";
import { activeSuspension } from "./quran-day-suspension";
import { chatCounts, chatFirst, chatStatuses, type ChatStatus } from "./suspension-chat";

// ═══════════════ «اليوم القرآنيّ» (المرحلة ٣): الاعتذار والإيقاف ═══════════════
//
// الأسباب والأعذار تقرؤها إدارة المنصّة وحدها وتبتّ فيها؛ ومدير البرنامج يطّلع على الأسماء والحال.
// الإيقاف لا يمسّ قيد الحافظ ولا سجلّه، وإنّما يُغلق شاشته ويُعفي أيّامه (quran-day-suspension).

type Db = PrismaClient | Prisma.TransactionClient;
const TEXT_MAX = 500;
const dateVal = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && isoOf(new Date(v)) === v;
export const textOf = (v: unknown, missing: "quranDayReasonRequired" | "chatTextRequired" = "quranDayReasonRequired"): string => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > TEXT_MAX) throw verr(missing);
  return s;
};

export const isPlatformAdmin = (roles: readonly Role[]): boolean => roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r));
const assertPlatform = (roles: readonly Role[]) => { if (!isPlatformAdmin(roles)) throw aerr("notAuthorizedInMuddakir"); };

// ── من سيُوقَف عند الإغلاق ──

export interface ClosingRow { studentId: string; name: string; listener: string; /** له اعتذارٌ لم يُبتّ فيه. */ apologyPending: boolean }

/** من حُضِّر في اليوم الحيّ فقد حضر، ولو أُغلق اليوم قبل دوره. */
export const ATTENDED = ["PRESENT", "LEFT"] as const;

/** من حضر اليوم: سُجّل له تسميعٌ (علامةٌ لم يُتراجع عنها)، أو حُضِّر. */
async function heardIn(db: Db, dayId: string, studentIds?: string[]): Promise<Set<string>> {
  const where = { dayId, ...(studentIds ? { studentId: { in: studentIds } } : {}) };
  const [rows, came] = await Promise.all([db.quranDayEvent.findMany({ where }), db.quranDayAttendance.findMany({ where: { ...where, status: { in: [...ATTENDED] } } })]);
  return new Set([...liveMarks(rows.map((e) => ({ ...e, type: e.type as QuranDayType }))), ...came].map((e) => e.studentId));
}

/** من أُعيد وعليه يومٌ تعويضيّ لم يوفِّه ولم يغب عنه. `makeupDate` فارغ: بانتظار أن يحدّد المدير موعده. */
export const owedRows = (db: Db) => db.quranDaySuspension.findMany({ where: { decision: "RESTORED", makeupDayId: null } });
/** هل حان موعده في هذا اليوم أو قبله؟ */
export const isDue = (o: { makeupDate: Date | null }, date: string): boolean => !!o.makeupDate && isoOf(o.makeupDate) <= date;

/**
 * المسندون إلى مسمّعٍ عامل ولم يُسمَّع لهم وليس لهم اعتذارٌ مقبول. في اليوم التعويضيّ يُسأل أصحاب الموعد
 * وحدهم، وفي غيره يُستثنى من موعده بعده أو لم يُحدَّد. وفي اليوم الحيّ: من حضّره المشرف «غائباً» وحده. ولا يُسأل من لا محفوظ له: لا شيء يسمّعه.
 */
export async function closingList(db: Db, day: QuranDay): Promise<ClosingRow[]> {
  const date = makkahDayDate(day.openedAt);
  const [assigned, active, heard, owed, stopped, suspensions] = await Promise.all([
    day.live ? db.quranDayAttendance.findMany({ where: { dayId: day.id, status: "ABSENT" } }).then((r) => r.map((a) => ({ studentId: a.studentId, listenerUserId: "" })))
      : db.muddakirListening.findMany({ where: { endedAt: null } }),
    activeHafizIds(db), heardIn(db, day.id), owedRows(db),
    db.muddakirListener.findMany({ where: { stoppedAt: { not: null } }, select: { userId: true } }),
    db.quranDaySuspension.findMany({ where: { OR: [{ decision: null }, { dayId: day.id }] }, select: { studentId: true } }),
  ]);
  const off = new Set(stopped.map((l) => l.userId)), done = new Set(suspensions.map((x) => x.studentId));
  const dueBy = (id: string) => owed.some((o) => o.studentId === id && isDue(o, date));
  const dueLater = (id: string) => owed.some((o) => o.studentId === id && !isDue(o, date));
  const asked = assigned.filter(({ studentId: id, listenerUserId }) =>
    active.has(id) && !heard.has(id) && !done.has(id) && !off.has(listenerUserId) && (day.makeup ? dueBy(id) : !dueLater(id)));
  const ids = asked.map((a) => a.studentId);
  const [students, listeners, memorized, apologies] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: asked.map((a) => a.listenerUserId) } }, select: { id: true, nameAsInId: true } }),
    db.muddakirFace.findMany({ where: { studentId: { in: ids }, state: { not: MuddakirFaceState.NEW } }, distinct: ["studentId"], select: { studentId: true } }),
    db.quranDayApology.findMany({ where: { studentId: { in: ids }, status: { not: "REJECTED" }, OR: [{ dayId: null }, { dayId: day.id }] }, select: { studentId: true, status: true } }),
  ]);
  const has = (list: { studentId: string }[], id: string) => list.some((x) => x.studentId === id);
  return students
    .filter((s) => has(memorized, s.id) && !has(apologies.filter((a) => a.status === "ACCEPTED"), s.id))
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
  const due = owed.filter((o) => isDue(o, date)).map((o) => o.studentId);
  const waiting = owed.filter((o) => !isDue(o, date) && !heard.has(o.studentId)).map((o) => o.studentId); // اعتذارهم لموعدهم، لا لهذا اليوم
  const absent = list.map((r) => r.studentId);
  await tx.quranDaySuspension.updateMany({
    where: { id: { in: owed.filter((o) => heard.has(o.studentId) || absent.includes(o.studentId)).map((o) => o.id) } }, data: { makeupDayId: day.id },
  });
  await tx.quranDayApology.updateMany({ where: { dayId: null, studentId: day.makeup ? { in: due } : { notIn: waiting } }, data: { dayId: day.id } });
  await tx.quranDaySuspension.createMany({ data: absent.map((studentId) => ({ studentId, dayId: day.id, suspendedBy: actorId, suspendedAt: now })) });
  await tx.auditLog.createMany({ data: absent.map((id) => ({ action: "SUSPEND" as const, entity: "MuddakirProfile", entityId: id, actorId, label: "QURAN DAY ABSENT" })) });
  await chargeAbsent(tx, day, absent, actorId);
  // نتيجة من كان له موعدٌ تعويضيّ، لإدارة المنصّة.
  const admins = await platformIds(tx);
  for (const o of owed) {
    if (heard.has(o.studentId)) await notify(tx, admins, "HASAD_CAME", o.studentId, { day: date });
    else if (absent.includes(o.studentId)) await notify(tx, admins, "HASAD_MISSED", o.studentId, { day: date });
  }
  return absent.length;
}

/** وصل بعد الإغلاق تسميعٌ وقع قبله (انقطاع شبكة): حضر، فيُرفع إيقافه إن لم تبتّ الإدارة فيه. */
export async function liftIfHeard(tx: Prisma.TransactionClient, dayIds: string[], studentIds: string[], actorId: string): Promise<void> {
  const open = await tx.quranDaySuspension.findMany({ where: { decision: null, dayId: { in: dayIds }, studentId: { in: studentIds } } });
  for (const x of open) {
    if (!(await heardIn(tx, x.dayId, [x.studentId])).size) continue;
    await tx.quranDaySuspension.update({ where: { id: x.id }, data: { decision: "ATTENDED", decidedBy: actorId, decidedAt: new Date() } });
    await tx.auditLog.create({ data: { action: "RESUME", entity: "MuddakirProfile", entityId: x.studentId, actorId, label: "QURAN DAY ATTENDED" } });
    await refundAbsent(tx, x.dayId, x.studentId, actorId);
    // كان موعده التعويضيّ وأُبلغت الإدارة بغيابه.
    const makeup = await tx.quranDaySuspension.findFirst({ where: { studentId: x.studentId, makeupDayId: x.dayId }, select: { id: true } });
    if (makeup) await notify(tx, await platformIds(tx), "HASAD_CAME", x.studentId, { day: makkahDayDate(x.suspendedAt) });
  }
}

// ── الحافظ ──

export interface MyQuranDay {
  suspension: { excuseSent: boolean } | null;
  apology: { status: string } | null;
  canApologise: boolean;
  /** عليه يومٌ تعويضيّ، و`date` فارغٌ حتّى يحدّده المدير. */
  makeup: { date: string | null } | null;
  /** آخر إيقافٍ له بُتّ فيه وفي محادثته ما يُقرأ. */
  pastChat: boolean;
}

/** ملفّ الحافظ صاحب الحساب نفسه؛ لا يكتب عنه غيره. */
export async function ownStudent(userId: string, db: PrismaClient): Promise<string> {
  const s = await db.student.findUnique({ where: { userId }, select: { id: true, deletedAt: true } });
  if (!s || s.deletedAt || !(await enrolledHafizIds(db)).has(s.id)) throw aerr("notEnrolledInMuddakir");
  return s.id;
}

export async function myQuranDay(userId: string, db: PrismaClient = prisma): Promise<MyQuranDay> {
  const studentId = await ownStudent(userId, db);
  const [x, a, owed, open, last] = await Promise.all([
    activeSuspension(db, studentId),
    db.quranDayApology.findFirst({ where: { studentId, dayId: null }, orderBy: { submittedAt: "desc" } }),
    owedRows(db), db.quranDay.findFirst({ where: { closedAt: null }, select: { id: true } }),
    db.quranDaySuspension.findFirst({ where: { studentId }, orderBy: { suspendedAt: "desc" } }),
  ]);
  const mine = owed.find((o) => o.studentId === studentId);
  return {
    suspension: x && { excuseSent: !!x.excuseAt },
    apology: a && { status: a.status },
    canApologise: !x && !open && (!a || a.status === "REJECTED"),
    makeup: mine ? { date: mine.makeupDate && isoOf(mine.makeupDate) } : null,
    pastChat: !!last?.decision && !!(await chatCounts(db, [last], userId)).get(last.id)?.total,
  };
}

/** اعتذار الحافظ قبل اليوم. */
export async function apologise(userId: string, reason: unknown, db: PrismaClient = prisma): Promise<void> {
  const studentId = await ownStudent(userId, db);
  const text = textOf(reason);
  if (await activeSuspension(db, studentId)) throw verr("hafizSuspended");
  if (await db.quranDay.findFirst({ where: { closedAt: null }, select: { id: true } })) throw verr("quranDayOpenNow");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`; // ضغطتان معاً: الثانية ترى الأولى
    if (await tx.quranDayApology.findFirst({ where: { studentId, dayId: null, status: { not: "REJECTED" } }, select: { id: true } })) throw verr("quranDayApologyExists");
    await tx.quranDayApology.create({ data: { studentId, reason: text, submittedBy: userId } });
  });
}

/** عذر الموقوف، يكتبه بنفسه مرّة. */
export async function sendExcuse(userId: string, excuse: unknown, db: PrismaClient = prisma): Promise<void> {
  const studentId = await ownStudent(userId, db);
  const text = textOf(excuse);
  const r = await db.quranDaySuspension.updateMany({ where: { studentId, decision: null, excuseAt: null }, data: { excuse: text, excuseBy: userId, excuseAt: new Date() } });
  if (!r.count) throw verr((await activeSuspension(db, studentId)) ? "quranDayDecided" : "quranDayNotSuspended");
}

// ── الإدارة ──

interface Row { id: string; studentId: string; name: string }
export interface AbsenceView {
  /** إدارة المنصّة: تقرأ الأعذار وتبتّ. وإلّا فالنصوص null. */
  admin: boolean;
  apologies: (Row & { status: string; at: string; reason: string | null; summary: RecordSummary })[];
  suspended: (Row & { at: string; hasExcuse: boolean; excuse: string | null; /** اعتذاره قبل اليوم ولم يُقبل. */ apology: string | null; /** رسائل محادثته، وما لم يقرأه هذا الإداريّ منها. صفرٌ لغير إدارة المنصّة. */ messages: number; fresh: number; /** حال محادثته وآخر ما فيها. null لغير إدارة المنصّة. */ chat: ChatStatus | null; summary: RecordSummary; history: HasadHistory })[];
  /** بانتظار يومٍ تعويضيّ: `makeupDate` فارغٌ حتّى يحدّده المدير. */
  owed: (Row & { makeupDate: string | null; listenerId: string | null; listener: string | null; history: HasadHistory })[];
  decided: (Row & { decision: string; at: string; by: string | null; reason: string | null; /** في محادثته ما يُقرأ. */ chat: boolean })[];
  /** المسمّعون العاملون، لاختيار مسمّع اليوم التعويضيّ. */
  listeners: { id: string; name: string }[];
}

/** الصفحة كلّها: الغياب عن الحصاد، والغياب عن اللقاء، ومن يحدّد الموعد التعويضيّ. */
export interface AbsencePage extends AbsenceView { meeting: Awaited<ReturnType<typeof meetingAbsences>>; schedules: boolean }

export async function absenceView(reader: { id: string; roles: readonly Role[]; impersonating?: boolean }, db: PrismaClient = prisma): Promise<AbsenceView> {
  const admin = isPlatformAdmin(reader.roles);
  const [all, suspensions, enrolled, active, assigned] = await Promise.all([
    db.quranDayApology.findMany({ orderBy: { submittedAt: "desc" } }),
    db.quranDaySuspension.findMany({ orderBy: { suspendedAt: "desc" } }), enrolledHafizIds(db),
    db.muddakirListener.findMany({ where: { stoppedAt: null }, select: { userId: true } }),
    db.muddakirListening.findMany({ where: { endedAt: null } }),
  ]);
  const apologies = all.filter((a) => !a.dayId && enrolled.has(a.studentId));
  const stopped = suspensions.filter((x) => !x.decision && enrolled.has(x.studentId));
  const decided = suspensions.filter((x) => x.decision).sort((a, b) => b.decidedAt!.getTime() - a.decidedAt!.getTime()).slice(0, 50);
  const chats = admin ? await chatStatuses(db, [...stopped, ...decided], reader) : null;
  const [students, users, records, history] = await Promise.all([
    db.student.findMany({ where: { id: { in: [...apologies, ...suspensions].map((x) => x.studentId) } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: [...active.map((l) => l.userId), ...decided.map((x) => x.decidedBy!)] } }, select: { id: true, nameAsInId: true } }),
    quranDayRecords([...new Set([...apologies, ...stopped].map((x) => x.studentId))], admin, db),
    hasadHistory(suspensions.filter((x) => enrolled.has(x.studentId)).map((x) => x.studentId), db),
  ]);
  const nameOf = new Map(students.map((s) => [s.id, s.user.nameAsInId])), userName = new Map(users.map((u) => [u.id, u.nameAsInId]));
  const working = new Set(active.map((l) => l.userId));
  const row = (x: { id: string; studentId: string }): Row => ({ id: x.id, studentId: x.studentId, name: nameOf.get(x.studentId) ?? "" });
  return {
    admin,
    apologies: apologies.map((a) => ({ ...row(a), status: a.status, at: a.submittedAt.toISOString(), reason: admin ? a.reason : null, summary: records.get(a.studentId)!.summary })),
    suspended: chatFirst(stopped.map((x) => {
      const chat = chats?.get(x.id);
      return {
        ...row(x), at: x.suspendedAt.toISOString(), hasExcuse: !!x.excuseAt, excuse: admin ? x.excuse : null,
        apology: admin ? all.find((a) => a.studentId === x.studentId && a.dayId === x.dayId)?.reason ?? null : null,
        messages: chat?.total ?? 0, fresh: chat?.fresh ?? 0, chat: chat ? { state: chat.state, last: chat.last } : null, summary: records.get(x.studentId)!.summary, history: history.get(x.studentId)!,
      };
    })),
    owed: suspensions.filter((x) => x.decision === "RESTORED" && !x.makeupDayId && enrolled.has(x.studentId)).map((x) => {
      const by = assigned.find((a) => a.studentId === x.studentId)?.listenerUserId;
      const listenerId = by && working.has(by) ? by : null;
      return { ...row(x), makeupDate: x.makeupDate && isoOf(x.makeupDate), listenerId, listener: listenerId && (userName.get(listenerId) ?? null), history: history.get(x.studentId)! };
    }).sort((a, b) => Number(!!a.makeupDate) - Number(!!b.makeupDate)),
    decided: decided.map((x) => ({ ...row(x), decision: x.decision!, at: x.decidedAt!.toISOString(), by: x.decision === "ATTENDED" ? null : userName.get(x.decidedBy!) ?? null, reason: x.reason, chat: !!chats?.get(x.id)?.total })),
    listeners: active.map((l) => ({ id: l.userId, name: userName.get(l.userId) ?? "" })).sort((a, b) => a.name.localeCompare(b.name, "ar")),
  };
}

/** ما ينتظر قراراً في صفحة الغياب: اعتذاراتٌ وموقوفون (بتّها لإدارة المنصّة وحدها)، ومن لم يُحدَّد يومه التعويضيّ لمن يحدّده. */
export async function absencePending(roles: readonly Role[], schedules: boolean, db: PrismaClient = prisma): Promise<number> {
  const studentId = { in: [...(await enrolledHafizIds(db))] };
  const decides = isPlatformAdmin(roles);
  const [apologies, suspended, stopped, owed] = await Promise.all([
    decides ? db.quranDayApology.count({ where: { studentId, dayId: null, status: "PENDING" } }) : 0,
    decides ? db.quranDaySuspension.count({ where: { studentId, decision: null } }) : 0,
    decides ? db.muddakirMeetingStop.count({ where: { studentId, decision: null } }) : 0,
    schedules ? db.quranDaySuspension.count({ where: { studentId, decision: "RESTORED", makeupDayId: null, makeupDate: null } }) : 0,
  ]);
  return apologies + suspended + stopped + owed;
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

/** «إعادة»: يُرفع إيقافه ويُطلب تعهّده (muddakir-pledge)، ويُبلَّغ مدير مُدَّكِر ليحدّد يومه التعويضيّ ومسمّعه. */
export async function restoreHafiz(actor: { id: string; roles: Role[] }, id: string, reason: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  assertPlatform(actor.roles);
  const text = typeof reason === "string" && reason.trim() ? textOf(reason) : null;
  await db.$transaction(async (tx) => {
    const r = await tx.quranDaySuspension.updateMany({ where: { id, decision: null }, data: { decision: "RESTORED", decidedBy: actor.id, decidedAt: now, reason: text } });
    if (!r.count) throw verr("quranDayDecided");
    const { studentId } = await tx.quranDaySuspension.findUniqueOrThrow({ where: { id } });
    await tx.auditLog.create({ data: { action: "RESUME", entity: "MuddakirProfile", entityId: studentId, actorId: actor.id, label: "QURAN DAY RESTORED" } });
    await notify(tx, await managersToTell(tx), "HASAD_RESTORED", studentId);
  });
}

/**
 * «خطأ في التحضير»: كان حاضراً وحُضِّر غائباً. يُصحَّح تحضيره، ويُرفع إيقافه بلا يومٍ تعويضيّ، ويُردّ ما خُصم.
 * ويصحّ بعد إعادته ما لم يحضر يومه التعويضيّ. والإعادة وحدها لا تردّ شيئاً.
 */
export async function fixAttendanceError(actor: { id: string; roles: Role[] }, id: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  assertPlatform(actor.roles);
  await db.$transaction(async (tx) => {
    const r = await tx.quranDaySuspension.updateMany({
      where: { id, makeupDayId: null, OR: [{ decision: null }, { decision: "RESTORED" }] }, data: { decision: "ATTENDED", decidedBy: actor.id, decidedAt: now, makeupDate: null },
    });
    if (!r.count) throw verr("quranDayDecided");
    const { studentId, dayId } = await tx.quranDaySuspension.findUniqueOrThrow({ where: { id } });
    await tx.quranDayAttendance.updateMany({ where: { dayId, studentId, status: "ABSENT" }, data: { status: "LEFT", markedBy: actor.id, markedAt: now } });
    await refundAbsent(tx, dayId, studentId, actor.id);
    await tx.auditLog.create({ data: { action: "RESUME", entity: "MuddakirProfile", entityId: studentId, actorId: actor.id, label: "QURAN DAY ATTENDANCE FIXED" } });
  });
}

/** موعد اليوم التعويضيّ ومسمّعه، يحدّدهما مدير مُدَّكِر (الصلاحيّة على المسار)، وتُبلَّغ بهما الإدارة. يُغيَّر ما لم يُوفَّ. */
export async function scheduleMakeup(actorId: string, id: string, date: unknown, listenerId: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (!isDay(date) || date < makkahDayDate(now)) throw verr("quranDayMakeupDate");
  if (typeof listenerId !== "string" || !listenerId) throw verr("listenerNotFound");
  const x = (await owedRows(db)).find((o) => o.id === id);
  if (!x) throw verr("quranDayDecided");
  const his = await db.muddakirListening.findMany({ where: { listenerUserId: listenerId, endedAt: null }, select: { studentId: true } });
  if (his.every((a) => a.studentId !== x.studentId)) await moveToListener(actorId, listenerId, x.studentId, db);
  else if (await db.muddakirListener.findFirst({ where: { userId: listenerId, stoppedAt: { not: null } }, select: { id: true } })) throw verr("listenerIsStopped");
  const r = await db.quranDaySuspension.updateMany({ where: { id, makeupDayId: null }, data: { makeupDate: dateVal(date) } });
  if (!r.count) throw verr("quranDayDecided");
  await db.auditLog.create({ data: { action: "UPDATE", entity: "QuranDaySuspension", entityId: id, actorId, label: `QURAN DAY MAKEUP ${date}` } });
  await notify(db, (await platformIds(db)).filter((u) => u !== actorId), "HASAD_SCHEDULED", x.studentId, { day: date, toId: listenerId });
}
