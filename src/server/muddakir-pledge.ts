import type { MuddakirPledge, Prisma, PrismaClient, QuranDaySuspension, Role } from "@prisma/client";

import type { Locale } from "@/lib/locale";
import { makkahDayDate } from "@/lib/makkah-day";
import { pledgeText, type PledgeKind } from "@/lib/pledge-text";
import { prisma } from "@/lib/prisma";
import { isSignature, type Stroke } from "@/lib/signature";
import { aerr, verr } from "./errors";
import { managersToTell, notify, platformIds } from "./muddakir-notice";
import { enrolledHafizIds } from "./muddakir-profile";
import { muddakirCaps } from "./muddakir-staff";
import { lockStudentRow } from "./points-ledger";
import { quranDayRecords, type DayPresence } from "./quran-day-record";
import { activeSuspension } from "./quran-day-suspension";

// ═══════════════ تعهّد الحافظ (MUDDAKIR_RULES §٢٣) ═══════════════
//
// يُطلب ممّن أُعيد بعد غيابه عن برنامج الحصاد، وممّن أُوقف لغيابه الثاني عن اللقاء. يُحفظ ما وقّعه بنصّه واسمه
// وتوقيعه وتاريخه، ولا يُعدَّل. يراه الحافظ نفسه وإدارة المنصّة ومدير مُدَّكِر وحدهم.

type Db = PrismaClient | Prisma.TransactionClient;
interface Who { id: string; roles: Role[]; impersonating?: boolean }

/** أوّل يومٍ في النظام، يضبطه الترحيل: لا أثر رجعيّاً. null: لم يبدأ. */
export const PLEDGES_START = "muddakir.pledgesStartOn";
export async function pledgesStart(db: Db): Promise<string | null> {
  const v = (await db.setting.findFirst({ where: { programId: null, key: PLEDGES_START }, select: { value: true } }))?.value;
  return typeof v === "string" ? v : null;
}

export interface PendingPledge { kind: PledgeKind; ref: string }

/** تعهّدٌ عليه ولم يوقّعه. والموقوف عن الحصاد يُحادث الإدارة أوّلاً، وتعهّده بعد إعادته. */
export async function pendingPledge(db: Db, studentId: string): Promise<PendingPledge | null> {
  const start = await pledgesStart(db);
  if (!start || (await activeSuspension(db, studentId))) return null;
  const [back, stop] = await Promise.all([
    db.quranDaySuspension.findFirst({ where: { studentId, decision: "RESTORED" }, orderBy: { decidedAt: "desc" } }),
    db.muddakirMeetingStop.findFirst({ where: { studentId, decision: null } }),
  ]);
  const asked: PendingPledge[] = [
    ...(back && makkahDayDate(back.decidedAt!) >= start ? [{ kind: "HASAD" as const, ref: back.id }] : []),
    ...(stop ? [{ kind: "MEETING" as const, ref: stop.id }] : []),
  ];
  const signed = await db.muddakirPledge.findMany({ where: { ref: { in: asked.map((a) => a.ref) } }, select: { ref: true } });
  return asked.find((a) => !signed.some((s) => s.ref === a.ref)) ?? null;
}

export interface PledgeRow { id: string; kind: PledgeKind; signedAt: string }
export interface PledgeDoc extends PledgeRow { name: string; text: string; locale: Locale; strokes: Stroke[] }
export interface MyPledge {
  /** ما عليه توقيعه. */
  pending: (PendingPledge & { name: string }) | null;
  /** وقّع بعد إيقافه عن اللقاء، وينتظر موافقة الإدارة. */
  waiting: boolean;
  signed: PledgeRow[];
}
const row = (p: MuddakirPledge): PledgeRow => ({ id: p.id, kind: p.kind as PledgeKind, signedAt: p.signedAt.toISOString() });

/** ما على صاحب الحساب وما وقّعه. ومن دخل بحساب غيره لا يرى تعهّده ولا يوقّع عنه. */
export async function myPledge(who: Who, db: PrismaClient = prisma): Promise<MyPledge> {
  const s = await db.student.findUnique({ where: { userId: who.id }, select: { id: true, deletedAt: true, user: { select: { nameAsInId: true } } } });
  if (!s || s.deletedAt || who.impersonating) return { pending: null, waiting: false, signed: [] };
  const [enrolled, signed, stop] = await Promise.all([
    enrolledHafizIds(db), db.muddakirPledge.findMany({ where: { studentId: s.id }, orderBy: { signedAt: "desc" } }), db.muddakirMeetingStop.findFirst({ where: { studentId: s.id, decision: null } }),
  ]);
  const pending = enrolled.has(s.id) ? await pendingPledge(db, s.id) : null;
  return { pending: pending && { ...pending, name: s.user.nameAsInId }, waiting: !!stop && signed.some((p) => p.ref === stop.id), signed: signed.map(row) };
}

export async function signPledge(who: Who, input: { ref?: unknown; strokes?: unknown }, locale: Locale, db: PrismaClient = prisma, now: Date = new Date()): Promise<PledgeRow> {
  if (who.impersonating) throw aerr("chatOwnAccountOnly");
  if (!isSignature(input.strokes)) throw verr("pledgeUnsigned");
  const strokes = input.strokes;
  const s = await db.student.findUnique({ where: { userId: who.id }, select: { id: true, user: { select: { nameAsInId: true } } } });
  if (!s) throw aerr("notEnrolledInMuddakir");
  return db.$transaction(async (tx) => {
    await lockStudentRow(tx, s.id); // ضغطتان معاً: الثانية ترى الأولى
    const due = await pendingPledge(tx, s.id);
    if (!due || due.ref !== input.ref) throw verr("pledgeNotDue");
    const name = s.user.nameAsInId;
    const saved = await tx.muddakirPledge.create({ data: { studentId: s.id, kind: due.kind, ref: due.ref, name, text: pledgeText(due.kind, name, locale), locale, strokes, signedBy: who.id, signedAt: now } });
    await tx.auditLog.create({ data: { action: "CREATE", entity: "MuddakirPledge", entityId: s.id, actorId: who.id, label: due.kind } });
    await notify(tx, [...(await platformIds(tx)), ...(await managersToTell(tx))], due.kind === "HASAD" ? "PLEDGE_SIGNED" : "MEETING_PLEDGED", s.id);
    return row(saved);
  });
}

/** المستند: لصاحبه، ولإدارة المنصّة ومدير مُدَّكِر. */
export async function readPledge(who: Who, id: string, db: PrismaClient = prisma): Promise<PledgeDoc> {
  const p = await db.muddakirPledge.findUnique({ where: { id } });
  const owner = p && (await db.student.findUnique({ where: { id: p.studentId }, select: { userId: true } }))?.userId;
  if (!p || !((owner === who.id && !who.impersonating) || (await muddakirCaps(db, who)).manage)) throw verr("pledgeNotFound");
  return { ...row(p), name: p.name, text: p.text, locale: p.locale as Locale, strokes: p.strokes as Stroke[] };
}

export interface HasadHistory { /** برنامج الحصاد الماضي الذي سُئل فيه. */ last: DayPresence | null; /** آخر تعهّدٍ له بعد غيابٍ عن الحصاد. */ pledge: PledgeRow | null; /** غاب بعد تعهّده، ولم يُجدَّد له. */ due: boolean }

/** غاب بعد أن تعهّد، ولم يُعَد بتعهّدٍ جديد بعد غيابه. */
const absentAgain = (pledges: readonly { ref: string; signedAt: Date }[], suspensions: readonly QuranDaySuspension[]): boolean => {
  const last = suspensions.filter((x) => x.decision !== "ATTENDED").sort((a, b) => b.suspendedAt.getTime() - a.suspendedAt.getTime())[0];
  return !!last && !pledges.some((p) => p.ref === last.id) && pledges.some((p) => p.signedAt < last.suspendedAt);
};

/** بجانب كلّ حافظ: الحصاد الماضي وتعهّده. لإدارة المنصّة ومدير مُدَّكِر وحدهم (الصلاحيّة على المسار). */
export async function hasadHistory(studentIds: string[], db: PrismaClient = prisma): Promise<Map<string, HasadHistory>> {
  const mine = { studentId: { in: studentIds } };
  const [records, pledges, suspensions, open] = await Promise.all([
    quranDayRecords(studentIds, false, db), db.muddakirPledge.findMany({ where: { ...mine, kind: "HASAD" }, orderBy: { signedAt: "desc" } }),
    db.quranDaySuspension.findMany({ where: mine }), db.quranDay.findMany({ where: { closedAt: null }, select: { id: true } }),
  ]);
  return new Map(studentIds.map((id) => {
    const his = pledges.filter((p) => p.studentId === id);
    const last = records.get(id)!.days.find((d) => !d.makeup && !open.some((o) => o.id === d.dayId));
    return [id, { last: last?.status ?? null, pledge: his[0] ? row(his[0]) : null, due: absentAgain(his, suspensions.filter((x) => x.studentId === id)) }];
  }));
}

export const hasadHistoryOfAll = async (db: PrismaClient = prisma) => hasadHistory([...(await enrolledHafizIds(db))], db);
