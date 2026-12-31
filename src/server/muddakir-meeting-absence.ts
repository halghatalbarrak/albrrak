import type { PointEntry, Prisma, PrismaClient, Role } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { weekTotal } from "@/lib/points";
import { prisma } from "@/lib/prisma";
import { endStudent } from "./end-student";
import { aerr, verr } from "./errors";
import { hafizAndSupervisor, managersToTell, notify, platformIds, type NoticeKind } from "./muddakir-notice";
import { hasadHistory, pledgesStart, type PledgeRow } from "./muddakir-pledge";
import { enrolledHafizIds } from "./muddakir-profile";
import { PLATFORM_MANAGE_ROLES } from "./muddakir-staff";
import { liveEntries, lockStudentRow, postPoints, reversePoints } from "./points-ledger";
import { pointsValues } from "./points-values";
import { hafizStop } from "./quran-day-suspension";

// ═══════════════ الغياب عن اللقاء الأسبوعيّ (MUDDAKIR_RULES §٢٣) ═══════════════
//
// الغياب المعدود سطرٌ في دفتر النقاط (MEETING_ABSENT) مرجعه أوّل أيّام أسبوعه: به يُخصم أسبوعٌ كامل، ومنه يُعدّ.
// الأوّل تنبيه، والثاني إيقافٌ حتّى يوقّع تعهّداً وتوافق الإدارة، والثالث «مستحقٌّ للاستبعاد» بلا أثرٍ حتّى تقرّر.
// ما صُحّح يُردّ ولا يُعدّ. ولا يُعدّ ما قبل بدء النظام ولا ما قبل بداية الفصل.

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;
type Actor = { id: string; roles: Role[] };
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const shift = (iso: string, n: number) => isoOf(new Date(Date.parse(iso) + n * 86_400_000));
const RULE = "MEETING_ABSENT";
/** بداية الفصل: يضبطها مدير مُدَّكِر أو إدارة المنصّة، ومنها يُعاد العدّ. */
const TERM = "muddakir.termStartsOn";
export const EXPEL_AT = 3;

async function countFrom(db: Db): Promise<{ start: string; term: string } | null> {
  const start = await pledgesStart(db);
  if (!start) return null;
  const v = (await db.setting.findFirst({ where: { programId: null, key: TERM }, select: { value: true } }))?.value;
  return { start, term: typeof v === "string" && v > start ? v : start };
}
const absences = async (db: Db, from: string, studentId?: string): Promise<PointEntry[]> =>
  liveEntries(db, { rule: RULE, day: { gte: new Date(`${from}T00:00:00Z`) }, ...(studentId ? { studentId } : {}) });

/** أثر ما سجّله المشرف في حضور اللقاء، داخل معاملته. */
export async function meetingMarked(tx: Tx, a: { studentId: string; weekStart: string; status: string; actorId: string; now: Date }): Promise<void> {
  const from = await countFrom(tx);
  if (!from) return;
  const { studentId, actorId, now } = a, day = shift(a.weekStart, 6);
  await lockStudentRow(tx, studentId);
  const [live] = await liveEntries(tx, { studentId, rule: RULE, ref: a.weekStart });

  if (a.status !== "ABSENT") {
    if (!live) return;
    await reversePoints(tx, live, actorId);
    await tx.muddakirNotice.updateMany({ where: { studentId, seenAt: null, kind: { in: ["MEETING_WARNED", "MEETING_STOPPED", "MEETING_DUE"] satisfies NoticeKind[] }, data: { path: ["day"], equals: day } }, data: { seenAt: now } });
    if ((await absences(tx, from.term, studentId)).length < 2)
      await tx.muddakirMeetingStop.updateMany({ where: { studentId, decision: null }, data: { decision: "CANCELLED", decidedBy: actorId, decidedAt: now } });
    return;
  }

  // الموقوف والمعلّق لا يُعدّ عليه غياب.
  if (live || day < from.start || (await hafizStop(tx, studentId))) return;
  await postPoints(tx, studentId, { rule: RULE, ref: a.weekStart, day, code: "ABSENT", amount: -weekTotal(await pointsValues(tx)) }, actorId);
  const count = (await absences(tx, from.term, studentId)).length;
  if (!count) return;
  const admins = async () => [...(await platformIds(tx)), ...(await managersToTell(tx))];
  if (count === 1) return notify(tx, (await hafizAndSupervisor(tx, studentId)).hafiz, "MEETING_WARNED", studentId, { day });
  if (count >= EXPEL_AT) return notify(tx, await admins(), "MEETING_DUE", studentId, { day, count });
  await tx.muddakirMeetingStop.create({ data: { studentId, weekStart: new Date(`${a.weekStart}T00:00:00Z`), stoppedBy: actorId, stoppedAt: now } });
  await tx.auditLog.create({ data: { action: "SUSPEND", entity: "MuddakirProfile", entityId: studentId, actorId, label: "MEETING ABSENT" } });
  await notify(tx, await admins(), "MEETING_STOPPED", studentId, { day });
}

export interface MeetingAbsenceRow {
  studentId: string; name: string;
  /** أيّام غيابه في الفصل، الأحدث أوّلاً. */
  days: string[];
  stop: { id: string; pledge: PledgeRow | null } | null;
  due: boolean;
}

export async function meetingAbsences(db: PrismaClient = prisma): Promise<{ term: string; start: string; rows: MeetingAbsenceRow[] } | null> {
  const from = await countFrom(db);
  if (!from) return null;
  const [enrolled, entries, stops] = await Promise.all([enrolledHafizIds(db), absences(db, from.term), db.muddakirMeetingStop.findMany({ where: { decision: null } })]);
  const ids = [...new Set([...entries, ...stops].map((x) => x.studentId))].filter((id) => enrolled.has(id));
  const [students, pledges] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids } }, select: { id: true, user: { select: { nameAsInId: true } } } }), db.muddakirPledge.findMany({ where: { ref: { in: stops.map((s) => s.id) } } }),
  ]);
  const rows = students.map((s): MeetingAbsenceRow => {
    const days = entries.filter((e) => e.studentId === s.id).map((e) => isoOf(e.day)).sort().reverse(), stop = stops.find((x) => x.studentId === s.id), p = stop && pledges.find((x) => x.ref === stop.id);
    return { studentId: s.id, name: s.user.nameAsInId, days, stop: stop ? { id: stop.id, pledge: p ? { id: p.id, kind: "MEETING", signedAt: p.signedAt.toISOString() } : null } : null, due: days.length >= EXPEL_AT };
  });
  return { ...from, rows: rows.sort((a, b) => Number(b.due) - Number(a.due) || Number(!!b.stop) - Number(!!a.stop) || a.name.localeCompare(b.name, "ar")) };
}

const assertPlatform = (a: Actor) => { if (!a.roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r))) throw aerr("notAuthorizedInMuddakir"); };

/** موافقة الإدارة على عودة الموقوف عن اللقاء، بعد توقيعه. */
export async function approveMeetingReturn(actor: Actor, id: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  assertPlatform(actor);
  await db.$transaction(async (tx) => {
    if (!(await tx.muddakirPledge.count({ where: { ref: id } }))) throw verr("pledgeFirst");
    const r = await tx.muddakirMeetingStop.updateMany({ where: { id, decision: null }, data: { decision: "RESTORED", decidedBy: actor.id, decidedAt: now } });
    if (!r.count) throw verr("quranDayDecided");
    const { studentId } = await tx.muddakirMeetingStop.findUniqueOrThrow({ where: { id } });
    await tx.auditLog.create({ data: { action: "RESUME", entity: "MuddakirProfile", entityId: studentId, actorId: actor.id, label: "MEETING RESTORED" } });
    await notify(tx, (await hafizAndSupervisor(tx, studentId)).hafiz, "MEETING_RESTORED", studentId);
  });
}

/** «استبعاد» المستحقّ، بقرار الإدارة وحدها: تنتهي صفته ويبقى كلّ سجلّه (end-student). */
export async function excludeHafiz(actor: Actor, studentId: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  assertPlatform(actor);
  if (typeof studentId !== "string") throw verr("studentRequired");
  const [meeting, hasad, student] = await Promise.all([meetingAbsences(db), hasadHistory([studentId], db), db.student.findUnique({ where: { id: studentId }, select: { userId: true } })]);
  if (!student || !(meeting?.rows.some((r) => r.studentId === studentId && r.due) || hasad.get(studentId)?.due)) throw verr("excludeNotDue");
  await db.$transaction(async (tx) => {
    await endStudent(actor.id, student.userId, tx);
    const decided = { decision: "EXPELLED", decidedBy: actor.id, decidedAt: now };
    await tx.quranDaySuspension.updateMany({ where: { studentId, decision: null }, data: decided });
    await tx.muddakirMeetingStop.updateMany({ where: { studentId, decision: null }, data: decided });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "MuddakirProfile", entityId: studentId, actorId: actor.id, label: "EXCLUDED AFTER PLEDGE" } });
  });
}

export async function setTermStart(actorId: string, date: unknown, db: PrismaClient = prisma): Promise<void> {
  const from = await countFrom(db);
  if (!from || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || isoOf(new Date(date)) !== date || date < from.start || date > shift(makkahDayDate(new Date()), 366)) throw verr("termDateInvalid");
  await db.$transaction(async (tx) => {
    const was = await tx.setting.findFirst({ where: { programId: null, key: TERM }, select: { id: true } });
    if (was) await tx.setting.update({ where: { id: was.id }, data: { value: date } });
    else await tx.setting.create({ data: { key: TERM, value: date } });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "Setting", entityId: TERM, actorId, label: date } });
  });
}
