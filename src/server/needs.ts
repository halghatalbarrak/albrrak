import { Role, type PrismaClient } from "@prisma/client";

import { newestFirst } from "@/lib/date-order";
import { prisma } from "@/lib/prisma";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";

// احتياجات الحلقات: عامّةٌ يضيفها المدير ويغلقها، ويراها وليّ الأمر والمانح. بلا مبالغ ولا دفع.
// و«تواصل مع الإدارة»: رسالةٌ تصل المدير في الصفحة نفسها.

interface Actor { id: string; roles: Role[] }
const has = (a: Actor, ...of: Role[]) => a.roles.some((r) => of.includes(r));
export const managesNeeds = (a: Actor): boolean => has(a, Role.SUPER_ADMIN, Role.CIRCLE_MANAGER);
const assertManager = (a: Actor) => { if (!managesNeeds(a)) throw aerr("notAuthorizedGeneric"); };
const assertViewer = (a: Actor) => { if (!managesNeeds(a) && !has(a, Role.GUARDIAN, Role.DONOR)) throw aerr("notAuthorizedGeneric"); };

export interface NeedRow { id: string; title: string; count: number; description: string | null }
export interface AdminNeed extends NeedRow { createdAt: string; closedAt: string | null }
export interface ContactRow { id: string; name: string; phone: string | null; roles: Role[]; body: string; createdAt: string; handledAt: string | null }

const MAX_COUNT = 100_000, MAX_WAITING = 5, HANDLED_SHOWN = 30;

/** المفتوحة، الأحدث أوّلاً. */
export async function openNeeds(actor: Actor, db: PrismaClient = prisma): Promise<NeedRow[]> {
  assertViewer(actor);
  return db.communityNeed.findMany({ where: { closedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, count: true, description: true } });
}

function fieldsOf(b: { title?: unknown; count?: unknown; description?: unknown }) {
  const title = typeof b.title === "string" ? b.title.trim() : "", count = Number(b.count), description = (typeof b.description === "string" && b.description.trim()) || null;
  if (!title || title.length > 60) throw verr("needTitleInvalid");
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw verr("needCountInvalid");
  if ((description?.length ?? 0) > 200) throw verr("needDescriptionLong");
  return { title, count, description };
}

export async function saveNeed(actor: Actor, b: { id?: unknown; title?: unknown; count?: unknown; description?: unknown }, db: PrismaClient = prisma): Promise<{ id: string }> {
  assertManager(actor);
  const data = fieldsOf(b), id = typeof b.id === "string" ? b.id : null;
  return db.$transaction(async (tx) => {
    if (id && !(await tx.communityNeed.updateMany({ where: { id }, data })).count) throw verr("needNotFound");
    const saved = id ?? (await tx.communityNeed.create({ data: { ...data, createdById: actor.id } })).id;
    await emitEvent(tx, { type: id ? "NEED_CHANGED" : "NEED_ADDED", subjectType: "CommunityNeed", subjectId: saved, actorId: actor.id, payload: { title: data.title, count: data.count } });
    return { id: saved };
  });
}

/** يغلق الاحتياج فلا يراه غير الإدارة، أو يعيد فتحه. */
export async function setNeedClosed(actor: Actor, id: string, closed: boolean, db: PrismaClient = prisma): Promise<void> {
  assertManager(actor);
  await db.$transaction(async (tx) => {
    if (!(await tx.communityNeed.updateMany({ where: { id }, data: { closedAt: closed ? new Date() : null } })).count) throw verr("needNotFound");
    await emitEvent(tx, { type: closed ? "NEED_CLOSED" : "NEED_REOPENED", subjectType: "CommunityNeed", subjectId: id, actorId: actor.id });
  });
}

export async function sendContact(actor: Actor, raw: unknown, db: PrismaClient = prisma): Promise<void> {
  assertViewer(actor);
  const body = typeof raw === "string" ? raw.trim() : "";
  if (!body || body.length > 1000) throw verr("contactBodyInvalid");
  await db.$transaction(async (tx) => {
    // رسالتان معاً: الثانية تنتظر الأولى، فلا يُتجاوز الحدّ.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${actor.id} FOR UPDATE`;
    if ((await tx.contactMessage.count({ where: { userId: actor.id, handledAt: null } })) >= MAX_WAITING) throw verr("contactTooMany");
    const row = await tx.contactMessage.create({ data: { userId: actor.id, body } });
    await emitEvent(tx, { type: "CONTACT_SENT", subjectType: "ContactMessage", subjectId: row.id, actorId: actor.id });
  });
}

export const countContacts = (db: PrismaClient = prisma): Promise<number> => db.contactMessage.count({ where: { handledAt: null } });

/** الرسائل التي تنتظر في رئيسيّة الإدارة: مرسلها ووقتها. */
export async function waitingContacts(db: PrismaClient = prisma): Promise<{ id: string; name: string | null; createdAt: string }[]> {
  const rows = await db.contactMessage.findMany({ where: { handledAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, userId: true, createdAt: true } });
  const names = new Map((await db.user.findMany({ where: { id: { in: rows.map((m) => m.userId) } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]));
  return rows.map((m) => ({ id: m.id, name: names.get(m.userId) ?? null, createdAt: m.createdAt.toISOString() }));
}

/** صفحة الإدارة: الاحتياجات كلّها، والرسائل التي تنتظر، وآخر ما تمّ. */
export async function needsForAdmin(actor: Actor, db: PrismaClient = prisma): Promise<{ needs: AdminNeed[]; messages: ContactRow[] }> {
  assertManager(actor);
  const [needs, waiting, done] = await Promise.all([
    db.communityNeed.findMany(),
    db.contactMessage.findMany({ where: { handledAt: null } }),
    db.contactMessage.findMany({ where: { handledAt: { not: null } }, orderBy: { handledAt: "desc" }, take: HANDLED_SHOWN }),
  ]);
  const people = new Map((await db.user.findMany({ where: { id: { in: [...waiting, ...done].map((m) => m.userId) } }, select: { id: true, nameAsInId: true, phone: true, roles: true } })).map((u) => [u.id, u]));
  return {
    needs: newestFirst(needs, (n) => n.createdAt).sort((a, b) => Number(!!a.closedAt) - Number(!!b.closedAt))
      .map((n) => ({ id: n.id, title: n.title, count: n.count, description: n.description, createdAt: n.createdAt.toISOString(), closedAt: n.closedAt?.toISOString() ?? null })),
    messages: [...newestFirst(waiting, (m) => m.createdAt), ...done].map((m) => {
      const u = people.get(m.userId);
      return { id: m.id, name: u?.nameAsInId ?? "—", phone: u?.phone ?? null, roles: u?.roles ?? [], body: m.body, createdAt: m.createdAt.toISOString(), handledAt: m.handledAt?.toISOString() ?? null };
    }),
  };
}

export async function setContactHandled(actor: Actor, id: string, handled: boolean, db: PrismaClient = prisma): Promise<void> {
  assertManager(actor);
  const { count } = await db.contactMessage.updateMany({ where: { id }, data: handled ? { handledAt: new Date(), handledById: actor.id } : { handledAt: null, handledById: null } });
  if (!count) throw verr("messageNotFound");
}
