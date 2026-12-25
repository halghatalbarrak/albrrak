import { randomBytes } from "node:crypto";
import { MuddakirFaceState, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { toRanges } from "@/lib/muddakir";
import { canonicalEmail, emailVariants, normalizeSaudiPhone, phoneVariants } from "@/lib/phone";
import { type AuthProvider, defaultAuthProvider } from "./auth-provider";
import { aerr, verr } from "./errors";
import { activeHafizIds } from "./muddakir-profile";
import { type HafizSession, openSessions } from "./quran-day";
import { pausedHafizIds } from "./quran-day-suspension";
import { type ListenerLive, listenerTurn } from "./quran-day-live";

// ═══════════════ «اليوم القرآنيّ» (المرحلة ١): المسمّعون ═══════════════
//
// المسمّع صفةٌ مستقلّة (MuddakirListener): لا دورَ عامّاً ولا وظيفةَ طاقم، فلا تفتح في الخادم غير
// listenerView. يدخلها بنفسه من رابطٍ عامّ ينشئه المدير. وكلّ دوالّ المدير هنا صلاحيّتها على المسار
// (requireMuddakir "manage").

export const INVITE_DAYS = 7;
const PASSWORD_MIN = 8;
const ENTITY = "MuddakirListener";

export const listenerInviteUrl = (token: string): string =>
  `${(process.env.NEXT_PUBLIC_APP_URL ?? "https://halaqat-albarrak.com").replace(/\/$/, "")}/listener/join?token=${token}`;

const live = (now: Date) => ({ stoppedAt: null, expiresAt: { gt: now } });

// ── المدير ──

export interface ListenerInviteRow { id: string; url: string; expiresAt: string }
export interface ListenerRow { userId: string; name: string; phone: string | null; stopped: boolean; studentIds: string[] }
export interface ListenersAdmin {
  /** الروابط الصالحة الآن وحدها. */
  invites: ListenerInviteRow[];
  listeners: ListenerRow[];
  hafiz: { studentId: string; name: string }[];
}

export async function getListenersAdmin(db: PrismaClient = prisma, now: Date = new Date()): Promise<ListenersAdmin> {
  const [invites, listeners, assigned, enrolled] = await Promise.all([
    db.muddakirListenerInvite.findMany({ where: live(now), orderBy: { createdAt: "desc" } }),
    db.muddakirListener.findMany({ orderBy: { joinedAt: "desc" } }),
    db.muddakirListening.findMany({ where: { endedAt: null }, select: { studentId: true, listenerUserId: true } }),
    activeHafizIds(db),
  ]);
  const [users, students] = await Promise.all([
    db.user.findMany({ where: { id: { in: listeners.map((l) => l.userId) }, deletedAt: null }, select: { id: true, nameAsInId: true, phone: true } }),
    db.student.findMany({ where: { id: { in: [...enrolled] }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true } } } }),
  ]);
  const userOf = new Map(users.map((u) => [u.id, u]));
  const shown = new Set(students.map((s) => s.id));
  return {
    invites: invites.map((i) => ({ id: i.id, url: listenerInviteUrl(i.token), expiresAt: i.expiresAt.toISOString() })),
    listeners: listeners.flatMap((l) => {
      const u = userOf.get(l.userId);
      return u ? [{ userId: l.userId, name: u.nameAsInId, phone: u.phone, stopped: !!l.stoppedAt, studentIds: assigned.filter((a) => a.listenerUserId === l.userId && shown.has(a.studentId)).map((a) => a.studentId) }] : [];
    }),
    hafiz: students.map((s) => ({ studentId: s.id, name: s.user.nameAsInId })).sort((a, b) => a.name.localeCompare(b.name, "ar")),
  };
}

export async function createListenerInvite(actorId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<ListenerInviteRow> {
  const token = randomBytes(24).toString("hex");
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.muddakirListenerInvite.create({ data: { token, createdBy: actorId, expiresAt } });
    await tx.auditLog.create({ data: { action: "CREATE", entity: "MuddakirListenerInvite", entityId: created.id, actorId, label: "MUDDAKIR LISTENER LINK +" } });
    return created;
  });
  return { id: row.id, url: listenerInviteUrl(token), expiresAt: expiresAt.toISOString() };
}

export async function stopListenerInvite(actorId: string, id: string, db: PrismaClient = prisma): Promise<void> {
  const r = await db.muddakirListenerInvite.updateMany({ where: { id, stoppedAt: null }, data: { stoppedAt: new Date() } });
  if (r.count) await db.auditLog.create({ data: { action: "UPDATE", entity: "MuddakirListenerInvite", entityId: id, actorId, label: "MUDDAKIR LISTENER LINK −" } });
}

/** إيقافُ المسمّع يمنعه في الحال، ويبقى إسناده ليعود كما كان إن أعاده المدير. وحسابه لا يُمسّ. */
export async function setListenerStopped(actorId: string, userId: string, stopped: boolean, db: PrismaClient = prisma): Promise<void> {
  const row = await db.muddakirListener.findUnique({ where: { userId } });
  if (!row) throw verr("listenerNotFound");
  if (!!row.stoppedAt === stopped) return;
  await db.$transaction([
    db.muddakirListener.update({ where: { userId }, data: { stoppedAt: stopped ? new Date() : null } }),
    db.auditLog.create({ data: { action: "UPDATE", entity: ENTITY, entityId: userId, actorId, label: `MUDDAKIR LISTENER ${stopped ? "−" : "+"}` } }),
  ]);
}

/** ينقل حافظاً واحداً إلى مسمّعٍ، ومن عنده غيره باقون. */
export const moveToListener = (actorId: string, userId: string, studentId: string, db: PrismaClient = prisma): Promise<void> => assignToListener(actorId, userId, [studentId], db, true);

/** يضبط قائمة المسمّع كما اختارها المدير: من حُذف منها ينتهي إسناده، ومن كان عند غيره ينتقل إليه. `add`: يُضاف ولا يُحذف أحد. */
export async function assignToListener(actorId: string, userId: string, studentIds: readonly string[], db: PrismaClient = prisma, add = false): Promise<void> {
  const wanted = [...new Set(studentIds)];
  const listener = await db.muddakirListener.findUnique({ where: { userId } });
  if (!listener) throw verr("listenerNotFound");
  if (listener.stoppedAt) throw verr("listenerIsStopped");
  const enrolled = await activeHafizIds(db);
  const students = await db.student.findMany({ where: { id: { in: wanted }, deletedAt: null }, select: { id: true, userId: true } });
  if (students.length !== wanted.length || wanted.some((id) => !enrolled.has(id))) throw verr("hafizNotEnrolledInMuddakir");
  if (students.some((s) => s.userId === userId)) throw verr("listenerSelfAssign");
  await db.$transaction(async (tx) => {
    const active = await tx.muddakirListening.findMany({ where: { endedAt: null, OR: [{ listenerUserId: userId }, { studentId: { in: wanted } }] } });
    const stays = new Set(active.filter((a) => a.listenerUserId === userId && wanted.includes(a.studentId)).map((a) => a.studentId));
    const paused = await pausedHafizIds(tx); // المعلّق لا يظهر في القائمة، ويبقى إسناده إلى أن يعود
    const ending = active.filter((a) => a.listenerUserId !== userId || (!add && !stays.has(a.studentId) && !paused.has(a.studentId)));
    const adding = wanted.filter((id) => !stays.has(id));
    if (!ending.length && !adding.length) return;
    await tx.muddakirListening.updateMany({ where: { id: { in: ending.map((a) => a.id) } }, data: { endedAt: new Date() } });
    await tx.muddakirListening.createMany({ data: adding.map((studentId) => ({ studentId, listenerUserId: userId, assignedBy: actorId })) });
    await tx.auditLog.create({ data: { action: "UPDATE", entity: ENTITY, entityId: userId, actorId, label: `MUDDAKIR LISTENER HUFFAZ +${adding.length} −${ending.length}` } });
  });
}

// ── الرابط العامّ ──

/** الرابط الصالح، أو خطأٌ واحدٌ للمنتهي والموقوف والمجهول. */
export async function assertListenerInvite(token: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ id: string }> {
  const row = typeof token === "string" && token ? await db.muddakirListenerInvite.findFirst({ where: { token, ...live(now) }, select: { id: true } }) : null;
  if (!row) throw verr("listenerInviteInvalid");
  return row;
}

export interface ListenerSignup { token: unknown; name: unknown; phone: unknown; password: unknown }

/** حسابٌ جديدٌ لمسمّع. من لرقمه حسابٌ لا يُنشأ له ثانٍ ولا تُمسّ كلمة مروره: يدخل بحسابه ثمّ joinAsListener. */
export async function registerListener(input: ListenerSignup, db: PrismaClient = prisma, provider: AuthProvider = defaultAuthProvider, now: Date = new Date()): Promise<{ userId: string }> {
  const invite = await assertListenerInvite(input.token, db, now);
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 100) throw verr("nameRequired");
  const phone = typeof input.phone === "string" ? input.phone.trim() : "";
  const canon = normalizeSaudiPhone(phone);
  if (!/^(9665\d{8}|(?!966|0)\d{10,15})$/.test(canon)) throw verr("listenerPhoneInvalid");
  const { password } = input;
  if (typeof password !== "string" || password.length < PASSWORD_MIN) throw verr("passwordMinEight");

  const email = canonicalEmail(phone);
  const known = await db.user.findFirst({ where: { OR: [{ email: { in: emailVariants(phone) } }, { phone: { in: phoneVariants(phone) } }] }, select: { id: true } });
  if (known) throw verr("listenerPhoneHasAccount");

  let authId: string;
  try {
    ({ authId } = await provider.createAuthUser({ email, phone: `+${canon}` }));
  } catch (e) {
    // البريد محجوزٌ في خدمة الدخول: حسابٌ قائمٌ لا نلمسه.
    const status = (e as { status?: number }).status;
    if (status === 409 || status === 422) throw verr("listenerPhoneHasAccount");
    throw e;
  }
  try {
    await provider.setPassword({ authId, password });
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { nameAsInId: name, gender: "MALE", phone: `+${canon}`, email, authId, roles: [] }, select: { id: true } });
      await tx.muddakirListener.create({ data: { userId: user.id, inviteId: invite.id } });
      await tx.auditLog.create({ data: { action: "CREATE", entity: ENTITY, entityId: user.id, actorId: user.id, label: "MUDDAKIR LISTENER JOIN" } });
      return { userId: user.id };
    });
  } catch (e) {
    await provider.deleteAuthUser({ authId }).catch(() => undefined); // حساب الدخول الذي أنشأناه للتوّ وحده
    throw e;
  }
}

/** صاحب الحساب الداخل يُضاف له الدور. ومن أوقفه المدير لا يعود برابط. */
export async function joinAsListener(userId: string, token: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const invite = await assertListenerInvite(token, db, now);
  const mine = await db.muddakirListener.findUnique({ where: { userId } });
  if (mine?.stoppedAt) throw aerr("listenerStopped");
  if (mine) return;
  await db.$transaction([
    db.muddakirListener.create({ data: { userId, inviteId: invite.id } }),
    db.auditLog.create({ data: { action: "CREATE", entity: ENTITY, entityId: userId, actorId: userId, label: "MUDDAKIR LISTENER JOIN" } }),
  ]);
}

// ── المسمّع ──

export const isListener = async (userId: string, db: PrismaClient = prisma): Promise<boolean> =>
  !!(await db.muddakirListener.findFirst({ where: { userId, stoppedAt: null }, select: { id: true } }));

export interface ListenerHafiz { id: string; name: string; pages: number; memorized: { from: number; to: number; fromSurah: number; toSurah: number }[] }

export interface ListenerView {
  listenerId: string;
  /** اليوم القرآنيّ المفتوح. null: مغلق، فلا جلسات. */
  dayId: string | null;
  /** لوحته في التوزيع الحيّ، وفيه لا يظهر له إلّا من على لوحته. null: بالإسناد اليدويّ. */
  live: ListenerLive | null;
  hafiz: (ListenerHafiz & Partial<HafizSession>)[];
}

/** شاشة المسمّع: المسندون إليه وحدهم، بالاسم والمحفوظ وحدهما، وتسميعهم في اليوم المفتوح. غير المسمّع والموقوف ⟵ ٤٠٣. */
export async function listenerView(userId: string, db: PrismaClient = prisma): Promise<ListenerView> {
  if (!(await isListener(userId, db))) throw aerr("listenerOnly");
  const turn = await listenerTurn(userId, db);
  const mine = turn ? (turn.studentId ? [{ studentId: turn.studentId }] : []) : await db.muddakirListening.findMany({ where: { listenerUserId: userId, endedAt: null }, select: { studentId: true } });
  const enrolled = mine.length ? await activeHafizIds(db) : new Set<string>();
  // الموقوف لا يُسمَّع له حتّى تعيده الإدارة.
  const suspended = new Set((await db.quranDaySuspension.findMany({ where: { decision: null }, select: { studentId: true } })).map((x) => x.studentId));
  const ids = mine.map((m) => m.studentId).filter((id) => enrolled.has(id) && !suspended.has(id));
  const [students, faces, mushaf, day] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.muddakirFace.findMany({ where: { studentId: { in: ids }, state: { not: MuddakirFaceState.NEW } }, orderBy: { page: "asc" }, select: { studentId: true, page: true } }),
    db.mushafFace.findMany({ select: { page: true, fromSurah: true, toSurah: true } }),
    openSessions(userId, ids, db),
  ]);
  const face = new Map(mushaf.map((f) => [f.page, f]));
  return {
    listenerId: userId,
    dayId: day?.dayId ?? null,
    live: turn?.live ?? null,
    hafiz: students
      .map((s) => {
        const session = day?.of.get(s.id);
        const pages = faces.filter((f) => f.studentId === s.id).map((f) => f.page);
        return { id: s.id, name: s.user.nameAsInId, pages: pages.length, memorized: toRanges(pages).map(([from, to]) => ({ from, to, fromSurah: face.get(from)?.fromSurah ?? 0, toSurah: face.get(to)?.toSurah ?? 0 })), ...session, ...(turn && session ? { hizbs: session.hizbs.filter((h) => turn.juzs.includes(h.juz)) } : {}) };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "ar")),
  };
}
