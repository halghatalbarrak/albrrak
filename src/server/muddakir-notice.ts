import { Role, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { verr } from "./errors";
import { managerIds, PLATFORM_MANAGE_ROLES } from "./muddakir-staff";

// ═══════════════ إشعارات مُدَّكِر داخل المنصّة ═══════════════
//
// صفٌّ لكلّ مستلم، يراه وحده إلى أن يضغط «علمت». لا رسالة تخرج من المنصّة. النصّ في الواجهة من `kind`.

type Db = PrismaClient | Prisma.TransactionClient;

export const NOTICE_KINDS = ["TRACK_REQUESTED", "TRACK_APPROVED", "TRACK_REJECTED", "TRACK_CHANGED", "HAFIZ_MOVED", "DEPUTY_SET", "DEPUTY_ENDED",
  "HASAD_RESTORED", "HASAD_SCHEDULED", "PLEDGE_SIGNED", "HASAD_CAME", "HASAD_MISSED", "HASAD_SOON",
  "MEETING_WARNED", "MEETING_STOPPED", "MEETING_PLEDGED", "MEETING_RESTORED", "MEETING_DUE", "MEETING_SOON"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** الأيّام بمكّة. ومن ذُكر فيه يُحفظ بمعرّفه، ويُقرأ اسمه عند العرض. */
export interface NoticeData { track?: number; day?: string; until?: string; count?: number; reason?: string; byId?: string; fromId?: string; toId?: string }
export interface Notice extends Omit<NoticeData, "byId" | "fromId" | "toId"> { by: string | null; from: string | null; to: string | null; id: string; kind: NoticeKind; /** الحافظ، إن كان المستلم غيره. */ name: string | null; at: string }

export async function notify(db: Db, userIds: readonly string[], kind: NoticeKind, studentId: string | null, data: NoticeData = {}): Promise<void> {
  const to = [...new Set(userIds)];
  if (to.length) await db.muddakirNotice.createMany({ data: to.map((userId) => ({ userId, studentId, kind, data: { ...data } })) });
}

/** إدارة المنصّة. */
export async function platformIds(db: Db): Promise<string[]> {
  return (await db.user.findMany({ where: { roles: { hasSome: [...PLATFORM_MANAGE_ROLES] as Role[] }, isActive: true, deletedAt: null }, select: { id: true } })).map((u) => u.id);
}
/** مدير مُدَّكِر. وإن لم يكن له مدير فإدارة المنصّة، لئلّا يضيع الإشعار. */
export async function managersToTell(db: Db): Promise<string[]> {
  const ids = await managerIds(db);
  return ids.length ? ids : platformIds(db);
}
/** الحافظ ومشرفه. */
export async function hafizAndSupervisor(db: Db, studentId: string): Promise<{ hafiz: string[]; supervisor: string[] }> {
  const [student, links] = await Promise.all([
    db.student.findUnique({ where: { id: studentId }, select: { userId: true } }),
    db.muddakirSupervision.findMany({ where: { studentId, endedAt: null }, select: { supervisorId: true } }),
  ]);
  return { hafiz: student ? [student.userId] : [], supervisor: links.map((l) => l.supervisorId) };
}

const SHOWN = 20;

/** ما لم يعلم به بعد، الأحدث أوّلاً. */
export async function myNotices(userId: string, db: PrismaClient = prisma): Promise<Notice[]> {
  const rows = await db.muddakirNotice.findMany({ where: { userId, seenAt: null, kind: { in: [...NOTICE_KINDS] } }, orderBy: { createdAt: "desc" }, take: SHOWN });
  const students = await db.student.findMany({ where: { id: { in: rows.flatMap((r) => (r.studentId ? [r.studentId] : [])) } }, select: { id: true, userId: true, user: { select: { nameAsInId: true } } } });
  const of = new Map(students.map((s) => [s.id, s]));
  const named = await db.user.findMany({ where: { id: { in: rows.flatMap((r) => { const d = r.data as NoticeData; return [d.byId, d.fromId, d.toId].filter((x) => x !== undefined); }) } }, select: { id: true, nameAsInId: true } });
  const nameOf = (id?: string) => (id ? named.find((u) => u.id === id)?.nameAsInId ?? "—" : null);
  return rows.map((r) => {
    const s = r.studentId ? of.get(r.studentId) : undefined, { byId, fromId, toId, ...data } = r.data as NoticeData;
    return { ...data, by: nameOf(byId), from: nameOf(fromId), to: nameOf(toId), id: r.id, kind: r.kind as NoticeKind, name: s && s.userId !== userId ? s.user.nameAsInId : null, at: r.createdAt.toISOString() };
  });
}

/** «علمت»: لصاحب الإشعار وحده. */
export async function seeNotice(userId: string, id: unknown, db: PrismaClient = prisma): Promise<void> {
  if (typeof id !== "string") throw verr("noChangeRequested");
  await db.muddakirNotice.updateMany({ where: { id, userId, seenAt: null }, data: { seenAt: new Date() } });
}
