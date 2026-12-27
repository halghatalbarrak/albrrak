import type { Prisma, PrismaClient, QuranDaySuspension } from "@prisma/client";

import { newestFirst } from "@/lib/date-order";
import { prisma } from "@/lib/prisma";
import type { Actor } from "./auth";
import { aerr, verr } from "./errors";
import { enrolledHafizIds } from "./muddakir-profile";
import { isPlatformAdmin, ownStudent, sendExcuse, textOf } from "./quran-day-absence";

// ═══════════════ محادثة الموقوف مع الإدارة قبل القرار النهائيّ (قرار المدير، ديسمبر ٢٠٢٦) ═══════════════
//
// على جداول المحادثات القائمة: محادثةٌ واحدة لكلّ إيقاف، ومعرّفها معرّف الإيقاف نفسه. عذره أوّل رسالة، ويبقى في
// مكانه (`QuranDaySuspension.excuse`) ولا يُنسخ. لإدارة المنصّة وصاحب الشأن وحدهما، ولا تُفتح بحسابٍ منتحَل.

type Db = PrismaClient | Prisma.TransactionClient;
type Who = Pick<Actor, "id" | "roles" | "impersonating">;
const KEPT = "QURAN DAY KEPT", ENTITY = "QuranDaySuspension";

export interface ChatLine {
  id: string; at: string;
  /** KEPT: قرارٌ بإبقائه موقوفاً، بلا نصّ. */
  kind: "EXCUSE" | "MESSAGE" | "KEPT";
  from: "HAFIZ" | "ADMIN";
  /** أرسلها القارئ نفسه. */
  mine: boolean;
  /** اسم كاتبها من الإدارة، للإدارة وحدها. */
  by: string | null;
  body: string | null;
  /** لم يقرأها القارئ قبل هذه المرّة. */
  fresh: boolean;
}
export interface SuspensionChat {
  id: string; studentId: string; name: string; suspendedAt: string;
  decision: string | null; decidedAt: string | null;
  lines: ChatLine[];
}

/**
 * حال المحادثة، واحدةٌ عند الإدارة كلّها: `WAITING` آخرها من الحافظ (وعذره رسالةٌ منه)، `NEW` لم يُكتب فيها شيء،
 * `UNREAD`/`READ` آخرها من الإدارة ولم يقرأه الحافظ أو قرأه. و«إبقاؤه موقوفاً» ردٌّ من الإدارة.
 */
export type ChatState = "WAITING" | "NEW" | "UNREAD" | "READ";
export interface ChatStatus {
  state: ChatState;
  /** آخر ما فيها. النصّ وكاتبه null بحسابٍ منتحَل. */
  last: Pick<ChatLine, "at" | "kind" | "from" | "mine" | "by" | "body"> | null;
}
const RANK: Record<ChatState, number> = { WAITING: 0, NEW: 1, UNREAD: 2, READ: 2 };
/** من ينتظر الردّ أوّلاً، ثمّ من لم يُراسَل، ثمّ الباقون؛ والأحدث أوّلاً في كلٍّ. */
export const chatFirst = <T extends { at: string; chat: ChatStatus | null }>(rows: readonly T[]): T[] =>
  newestFirst(rows, (x) => x.chat?.last?.at ?? x.at).sort((a, b) => (a.chat ? RANK[a.chat.state] : 0) - (b.chat ? RANK[b.chat.state] : 0));

/** ما كُتب في محادثات هؤلاء الموقوفين، بمن كتبه. */
async function linesOf(db: Db, rows: QuranDaySuspension[], readerId: string): Promise<Map<string, (Omit<ChatLine, "by"> & { senderId: string })[]>> {
  const ids = rows.map((r) => r.id);
  const [messages, kept, students] = await Promise.all([
    db.message.findMany({ where: { conversationId: { in: ids } } }), db.auditLog.findMany({ where: { entity: ENTITY, entityId: { in: ids }, label: KEPT } }),
    db.student.findMany({ where: { id: { in: rows.map((r) => r.studentId) } }, select: { id: true, userId: true } }),
  ]);
  const hafizUser = new Map(students.map((s) => [s.id, s.userId]));
  const read = new Set((await db.messageRead.findMany({ where: { userId: readerId, messageId: { in: [...ids, ...messages.map((m) => m.id), ...kept.map((k) => k.id)] } } })).map((r) => r.messageId));
  return new Map(rows.map((x) => {
    const line = (id: string, at: Date, kind: ChatLine["kind"], senderId: string, body: string | null) => {
      const mine = senderId === readerId;
      return { id, at: at.toISOString(), kind, from: kind !== "KEPT" && senderId === hafizUser.get(x.studentId) ? "HAFIZ" as const : "ADMIN" as const, mine, body, senderId, fresh: !mine && !read.has(id) };
    };
    return [x.id, [
      ...(x.excuseAt ? [line(x.id, x.excuseAt, "EXCUSE", x.excuseBy ?? "", x.excuse)] : []).map((l) => ({ ...l, from: "HAFIZ" as const })),
      ...messages.filter((m) => m.conversationId === x.id).map((m) => line(m.id, m.createdAt, "MESSAGE", m.senderId, m.body)),
      ...kept.filter((k) => k.entityId === x.id).map((k) => line(k.id, k.at, "KEPT", k.actorId, null)),
    ].sort((a, b) => a.at.localeCompare(b.at))];
  }));
}

const countOf = (l: { fresh: boolean; from: string }[]) => ({ total: l.length, fresh: l.filter((x) => x.fresh && x.from === "HAFIZ").length });

/** عدد ما في كلّ محادثة، وما لم يقرأه هذا الإداريّ ممّا كتبه الحافظ. */
export async function chatCounts(db: Db, rows: QuranDaySuspension[], readerId: string): Promise<Map<string, { total: number; fresh: number }>> {
  return new Map([...(await linesOf(db, rows, readerId))].map(([id, l]) => [id, countOf(l)]));
}

/** العدد وحال كلّ محادثة. لإدارة المنصّة وحدها، والمنع عند من يستدعيها. */
export async function chatStatuses(db: Db, rows: QuranDaySuspension[], reader: { id: string; impersonating?: boolean }): Promise<Map<string, ChatStatus & { total: number; fresh: number }>> {
  const lines = await linesOf(db, rows, reader.id);
  const answered = rows.flatMap((x) => { const last = lines.get(x.id)!.at(-1); return last?.from === "ADMIN" ? [{ studentId: x.studentId, last }] : []; });
  const [students, writers] = await Promise.all([
    db.student.findMany({ where: { id: { in: answered.map((a) => a.studentId) } }, select: { id: true, userId: true } }),
    db.user.findMany({ where: { id: { in: answered.map((a) => a.last.senderId) } }, select: { id: true, nameAsInId: true } }),
  ]);
  const reads = await db.messageRead.findMany({ where: { messageId: { in: answered.map((a) => a.last.id) }, userId: { in: students.map((s) => s.userId) } } });
  const seen = new Set(reads.map((r) => `${r.messageId} ${r.userId}`)), userOf = new Map(students.map((s) => [s.id, s.userId]));
  return new Map(rows.map((x) => {
    const l = lines.get(x.id)!, last = l.at(-1);
    const state: ChatState = !last ? "NEW" : last.from === "HAFIZ" ? "WAITING" : seen.has(`${last.id} ${userOf.get(x.studentId)}`) ? "READ" : "UNREAD";
    return [x.id, { ...countOf(l), state, last: last ? {
      at: last.at, kind: last.kind, from: last.from, mine: last.mine,
      by: reader.impersonating ? null : writers.find((w) => w.id === last.senderId)?.nameAsInId ?? null, body: reader.impersonating ? null : last.body,
    } : null }];
  }));
}

/** رسائل الموقوفين الجديدة على هذا الإداريّ، لعدد التبويب. العذر معدودٌ مع الموقوف نفسه. */
export async function freshChatMessages(who: Pick<Actor, "id" | "roles">, db: PrismaClient = prisma): Promise<number> {
  if (!isPlatformAdmin(who.roles)) return 0;
  const rows = await db.quranDaySuspension.findMany({ where: { decision: null, studentId: { in: [...(await enrolledHafizIds(db))] } } });
  return [...(await linesOf(db, rows, who.id)).values()].flat().filter((l) => l.fresh && l.from === "HAFIZ" && l.kind === "MESSAGE").length;
}

/** تنبيه الطرفين في أيّ صفحة: جديد الموقوفين على الإداريّ، وجديد الإدارة على الموقوف. ولا يصير به مقروءاً. */
export async function chatAlert(who: Who, db: PrismaClient = prisma): Promise<{ admin: number; mine: number }> {
  if (who.impersonating) return { admin: 0, mine: 0 };
  const admin = isPlatformAdmin(who.roles), me = await db.student.findUnique({ where: { userId: who.id }, select: { id: true } });
  if (!admin && !me) return { admin: 0, mine: 0 };
  const rows = await db.quranDaySuspension.findMany({ where: { decision: null, ...(admin ? {} : { studentId: me!.id }) } });
  if (!rows.length) return { admin: 0, mine: 0 };
  const [lines, enrolled] = await Promise.all([linesOf(db, rows, who.id), enrolledHafizIds(db)]);
  const count = (of: QuranDaySuspension[], from: ChatLine["from"]) => of.flatMap((x) => lines.get(x.id)!).filter((l) => l.fresh && l.from === from).length;
  return { admin: admin ? count(rows.filter((x) => enrolled.has(x.studentId)), "HAFIZ") : 0, mine: count(rows.filter((x) => x.studentId === me?.id), "ADMIN") };
}

const assertSelf = (who: Who) => { if (who.impersonating) throw aerr("chatOwnAccountOnly"); };
const assertAdmin = (who: Who) => { assertSelf(who); if (!isPlatformAdmin(who.roles)) throw aerr("notAuthorizedInMuddakir"); };

async function openRow(db: PrismaClient, x: QuranDaySuspension, reader: Who, admin: boolean): Promise<SuspensionChat> {
  const lines = (await linesOf(db, [x], reader.id)).get(x.id)!;
  const [student, writers] = await Promise.all([
    db.student.findUnique({ where: { id: x.studentId }, select: { user: { select: { nameAsInId: true } } } }),
    admin ? db.user.findMany({ where: { id: { in: lines.filter((l) => l.from === "ADMIN").map((l) => l.senderId) } }, select: { id: true, nameAsInId: true } }) : [],
  ]);
  const fresh = lines.filter((l) => l.fresh);
  if (fresh.length) await db.messageRead.createMany({ data: fresh.map((l) => ({ messageId: l.id, userId: reader.id })), skipDuplicates: true });
  return {
    id: x.id, studentId: x.studentId, name: student?.user.nameAsInId ?? "", suspendedAt: x.suspendedAt.toISOString(), decision: x.decision, decidedAt: x.decidedAt?.toISOString() ?? null,
    lines: lines.map(({ senderId, ...l }) => ({ ...l, by: writers.find((w) => w.id === senderId)?.nameAsInId ?? null })),
  };
}

/** يفتحها إداريٌّ فتصير مقروءةً عنده وحده. وبعد القرار تبقى للقراءة. */
export async function adminChat(who: Who, id: string, db: PrismaClient = prisma): Promise<SuspensionChat> {
  assertAdmin(who);
  const x = await db.quranDaySuspension.findUnique({ where: { id } });
  if (!x) throw verr("chatNotFound");
  return openRow(db, x, who, true);
}

/** محادثة الحافظ صاحب الحساب في آخر إيقافٍ له، ولو بُتّ فيه. null: لم يوقَف، أو لم يُكتب فيها شيء. */
export async function myChat(who: Who, db: PrismaClient = prisma): Promise<SuspensionChat | null> {
  assertSelf(who);
  const studentId = await ownStudent(who.id, db);
  const x = await db.quranDaySuspension.findFirst({ where: { studentId }, orderBy: { suspendedAt: "desc" } });
  if (!x) return null;
  const chat = await openRow(db, x, who, false);
  return x.decision && !chat.lines.length ? null : chat;
}

/** يكتب ما دام الإيقاف قائماً. القفل: رسالةٌ وقرارٌ معاً، فلا تُكتب بعده. */
async function write(db: PrismaClient, id: string, senderId: string, body: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ decision: string | null }[]>`SELECT "decision" FROM "QuranDaySuspension" WHERE "id" = ${id} FOR UPDATE`;
    if (!row) throw verr("chatNotFound");
    if (row.decision) throw verr("chatClosed");
    const now = new Date();
    await tx.conversation.upsert({ where: { id }, create: { id, lastMessageAt: now }, update: { lastMessageAt: now } });
    await tx.message.create({ data: { conversationId: id, senderId, body, createdAt: now } });
  });
}

export async function adminReply(who: Who, id: string, text: unknown, db: PrismaClient = prisma): Promise<void> {
  assertAdmin(who);
  const body = textOf(text, "chatTextRequired");
  const x = await db.quranDaySuspension.findUnique({ where: { id }, select: { studentId: true } });
  if (!x || !(await enrolledHafizIds(db)).has(x.studentId)) throw verr("chatNotFound");
  await write(db, id, who.id, body);
}

/** أوّل ما يكتبه الحافظ عذره، وما بعده رسائل. */
export async function hafizReply(who: Who, text: unknown, db: PrismaClient = prisma): Promise<void> {
  assertSelf(who);
  const studentId = await ownStudent(who.id, db);
  const body = textOf(text, "chatTextRequired");
  const x = await db.quranDaySuspension.findFirst({ where: { studentId, decision: null } });
  if (!x) throw verr("chatClosed");
  if (x.excuseAt) await write(db, x.id, who.id, body);
  else await sendExcuse(who.id, body, db);
}

/** «إبقاؤه موقوفاً»: يظهر له في المحادثة، ويبقى الإيقاف والمحادثة مفتوحين إلى إعادته أو فصله. */
export async function keepSuspended(who: Who, id: string, db: PrismaClient = prisma): Promise<void> {
  assertAdmin(who);
  await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ decision: string | null }[]>`SELECT "decision" FROM "QuranDaySuspension" WHERE "id" = ${id} FOR UPDATE`;
    if (!row || row.decision) throw verr("quranDayDecided");
    await tx.auditLog.create({ data: { action: "UPDATE", entity: ENTITY, entityId: id, actorId: who.id, label: KEPT } });
  });
}
