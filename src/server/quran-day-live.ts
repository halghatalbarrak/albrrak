import type { Prisma, PrismaClient, QuranDay } from "@prisma/client";
import { ProgramKey } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { distribute, foldHizb, isClosed, liveMarks, mayVisit, nextSegment, type QuranDayType, type Waiting } from "@/lib/muddakir";
import { aerr, verr } from "./errors";
import { enrolledHafizIds } from "./muddakir-profile";
import { memorizedHizb, openQuranDay } from "./quran-day";

// ═══════════════ «اليوم القرآنيّ» الحيّ: التحضير، ثمّ الإطلاق، ثمّ التوزيع ═══════════════
//
// كلّ تغييرٍ هنا يقفل صفّ اليوم ثمّ يوزّع، فلا يُرسل حافظان إلى لوحةٍ ولا حافظٌ إلى لوحتين. من يُوزَّع: من
// حُضِّر وبقي من محفوظه شيء. لا يمسّ ورد الحافظ ولا محفوظه، ولا يُحذف صفّ.

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;
export interface LiveActor { id: string; /** مدير البرنامج أو إدارة المنصّة. وإلّا فمشرفٌ على حفّاظه. */ manage: boolean }

export const ATTENDANCE = ["NONE", "PRESENT", "ABSENT", "LEFT"] as const;
export type Attendance = (typeof ATTENDANCE)[number];
export const BOARD_STATUS = ["OFF", "READY", "PAUSED"] as const;
export type BoardStatus = (typeof BOARD_STATUS)[number];

const liveDay = (db: Db) => db.quranDay.findFirst({ where: { closedAt: null, live: true } });

/** يفتح اليوم للتحضير، ويعطي كلّ مسمّعٍ عاملٍ رقم لوحته. */
export async function openLiveDay(actorId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<string> {
  const id = await openQuranDay(actorId, db, now, false, true);
  await change(actorId, async (tx, day) => { for (const l of await workingListeners(tx)) await boardOf(tx, day.id, l.id); }, db, now);
  return id;
}

/** يقفل اليوم، ويغيّر، ويوزّع. */
async function change(actorId: string, act: (tx: Tx, day: QuranDay) => Promise<string | void>, db: PrismaClient, now: Date): Promise<void> {
  await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "QuranDay" WHERE "closedAt" IS NULL AND "live" FOR UPDATE`;
    if (!locked) throw verr("quranDayNotOpen");
    const label = await act(tx, await tx.quranDay.findUniqueOrThrow({ where: { id: locked.id } }));
    if (label) await tx.auditLog.create({ data: { action: "UPDATE", entity: "QuranDay", entityId: locked.id, actorId, label } });
    const day = await tx.quranDay.findUniqueOrThrow({ where: { id: locked.id } });
    // أُوقف مسمّعٌ وعنده حافظ: يعود الحافظ إلى الانتظار.
    await endTurns(tx, day, { listenerUserId: { notIn: (await workingListeners(tx)).map((l) => l.id) } }, actorId, now);
    if (day.launchedAt && !day.pausedAt) await deal(tx, day, now);
  }, { timeout: 20_000 });
}

// ── الحال ──

async function workingListeners(db: Db): Promise<{ id: string; name: string }[]> {
  const rows = await db.muddakirListener.findMany({ where: { stoppedAt: null }, select: { userId: true } });
  const users = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId) }, deletedAt: null }, select: { id: true, nameAsInId: true } });
  return users.map((u) => ({ id: u.id, name: u.nameAsInId })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** لوحة المسمّع في اليوم، وتُنشأ له بالرقم التالي إن لم تكن. */
async function boardOf(tx: Tx, dayId: string, listenerUserId: string) {
  const found = await tx.quranDayBoard.findUnique({ where: { dayId_listenerUserId: { dayId, listenerUserId } } });
  if (found) return found;
  const last = await tx.quranDayBoard.aggregate({ where: { dayId }, _max: { number: true } });
  return tx.quranDayBoard.create({ data: { dayId, listenerUserId, number: (last._max.number ?? 0) + 1 } });
}

/** الحفّاظ الذين يُحضَّرون: الملحقون غير الموقوفين والمعلّقين. */
async function roster(db: Db): Promise<{ id: string; name: string }[]> {
  const [enrolled, suspended, frozen] = await Promise.all([
    enrolledHafizIds(db),
    db.quranDaySuspension.findMany({ where: { decision: null }, select: { studentId: true } }),
    db.enrollment.findMany({ where: { endedAt: null, suspendedAt: { not: null }, program: { key: ProgramKey.MUDDAKIR } }, select: { studentId: true } }),
  ]);
  const off = new Set([...suspended, ...frozen].map((x) => x.studentId));
  const students = await db.student.findMany({ where: { id: { in: [...enrolled].filter((id) => !off.has(id)) }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true } } } });
  return students.map((s) => ({ id: s.id, name: s.user.nameAsInId })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

interface Progress { hizbs: { hizb: number; juz: number; closed: boolean }[]; open: number[] }
async function progressOf(db: Db, dayId: string, ids: string[]): Promise<Map<string, Progress>> {
  const [memorized, rows] = await Promise.all([memorizedHizb(db, ids), db.quranDayEvent.findMany({ where: { dayId, studentId: { in: ids } }, orderBy: { seq: "asc" } })]);
  return new Map(ids.map((id) => {
    const mine = rows.filter((e) => e.studentId === id).map((e) => ({ ...e, type: e.type as QuranDayType }));
    const hizbs = memorized.of(id).map(({ hizb, juz }) => ({ hizb, juz, closed: isClosed(foldHizb(mine.filter((e) => e.hizb === hizb)).status) }));
    return [id, { hizbs, open: hizbs.filter((h) => !h.closed).map((h) => h.juz) }];
  }));
}

/** ما يُوزَّع عليه: الحاضرون المنتظرون، والمسمّعون الحاضرون، والفارغون منهم. */
async function floor(db: Db, day: QuranDay) {
  const [boards, listeners, people, marks, turns] = await Promise.all([
    db.quranDayBoard.findMany({ where: { dayId: day.id }, orderBy: { number: "asc" } }), workingListeners(db), roster(db),
    db.quranDayAttendance.findMany({ where: { dayId: day.id } }), db.quranDayTurn.findMany({ where: { dayId: day.id }, orderBy: { seq: "asc" } }),
  ]);
  const progress = await progressOf(db, day.id, people.map((p) => p.id));
  const active = turns.filter((t) => !t.endedAt);
  const present = boards.filter((b) => b.status === "READY" && listeners.some((l) => l.id === b.listenerUserId)).map((b) => b.listenerUserId);
  const served = (l: string) => turns.filter((t) => t.listenerUserId === l).length;
  const free = present.filter((l) => !active.some((t) => t.listenerUserId === l)).sort((a, b) => served(a) - served(b));
  const waiting: Waiting[] = people.flatMap((p) => {
    const mark = marks.find((m) => m.studentId === p.id);
    if (mark?.status !== "PRESENT" || active.some((t) => t.studentId === p.id) || !progress.get(p.id)!.open.length) return [];
    const mine = turns.filter((t) => t.studentId === p.id);
    return [{ id: p.id, visited: mine.filter((t) => t.heard).map((t) => t.listenerUserId), pinnedTo: mark.pinnedTo, since: (mine.at(-1)?.endedAt ?? mark.arrivedAt ?? mark.markedAt).getTime() }];
  });
  return { boards, listeners, people, marks, turns, progress, active, present, free, waiting };
}

async function deal(tx: Tx, day: QuranDay, now: Date): Promise<void> {
  const f = await floor(tx, day);
  for (const { student, listener } of distribute(f.waiting, f.free, f.present)) await seat(tx, day, student, listener, f.progress.get(student)!.open, now);
}

async function seat(tx: Tx, day: QuranDay, studentId: string, listenerUserId: string, open: number[], now: Date) {
  await tx.quranDayTurn.create({ data: { dayId: day.id, studentId, listenerUserId, juzs: nextSegment(open), startedAt: now } });
  await tx.quranDayAttendance.updateMany({ where: { dayId: day.id, studentId, pinnedTo: { not: null } }, data: { pinnedTo: null } });
}

/** ينهي مقاطع نشطة. ما سُمّع فيه شيءٌ يُعدّ مروراً. */
async function endTurns(tx: Tx, day: QuranDay, where: Prisma.QuranDayTurnWhereInput, actorId: string, now: Date): Promise<void> {
  for (const t of await tx.quranDayTurn.findMany({ where: { ...where, dayId: day.id, endedAt: null } })) {
    const rows = await tx.quranDayEvent.findMany({ where: { dayId: day.id, studentId: t.studentId, listenerUserId: t.listenerUserId, receivedAt: { gte: t.startedAt } } });
    await tx.quranDayTurn.update({ where: { id: t.id }, data: { endedAt: now, endedBy: actorId, heard: liveMarks(rows.map((e) => ({ ...e, type: e.type as QuranDayType }))).length > 0 } });
  }
}

// ── المشرف والمدير ──

export type LiveAction =
  | { action: "launch" } | { action: "pause" } | { action: "resume" }
  | { action: "attend"; studentIds: string[]; status: Attendance }
  | { action: "board"; listenerId: string; status?: BoardStatus; number?: number }
  | { action: "send"; studentId: string; listenerId: string }
  | { action: "end"; studentId: string };

/** حفّاظ المشرف وحدهم؛ وللمدير الكلّ. */
async function mineOf(db: Db, actor: LiveActor): Promise<(id: string) => boolean> {
  if (actor.manage) return () => true;
  const rows = await db.muddakirSupervision.findMany({ where: { supervisorId: actor.id, endedAt: null }, select: { studentId: true } });
  return (id) => rows.some((r) => r.studentId === id);
}

export function parseLiveAction(raw: unknown): LiveAction {
  const b = (raw ?? {}) as Record<string, unknown>;
  const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;
  if (b.action === "launch" || b.action === "pause" || b.action === "resume") return { action: b.action };
  if (b.action === "attend" && Array.isArray(b.studentIds) && b.studentIds.length > 0 && b.studentIds.every(id) && (ATTENDANCE as readonly unknown[]).includes(b.status))
    return { action: "attend", studentIds: [...new Set(b.studentIds)], status: b.status as Attendance };
  if (b.action === "board" && id(b.listenerId)) {
    const status = (BOARD_STATUS as readonly unknown[]).includes(b.status) ? (b.status as BoardStatus) : undefined;
    const number = Number.isInteger(b.number) && (b.number as number) > 0 && (b.number as number) < 1000 ? (b.number as number) : undefined;
    if (status || number) return { action: "board", listenerId: b.listenerId, status, number };
  }
  if (b.action === "send" && id(b.studentId) && id(b.listenerId)) return { action: "send", studentId: b.studentId, listenerId: b.listenerId };
  if (b.action === "end" && id(b.studentId)) return { action: "end", studentId: b.studentId };
  throw verr("noChangeRequested");
}

/** المشرف: التحضير والإطلاق. وللمدير فوقهما الأرقام والإيقاف والنقل، قبل الإطلاق وبعده. */
export async function runLiveAction(actor: LiveActor, a: LiveAction, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const managerOnly = a.action === "pause" || a.action === "resume" || a.action === "send" || a.action === "end" || (a.action === "board" && a.number !== undefined);
  if (managerOnly && !actor.manage) throw aerr("notAuthorizedInMuddakir");
  await change(actor.id, async (tx, day) => {
    switch (a.action) {
      case "launch": {
        if (day.launchedAt) return;
        const f = await floor(tx, day);
        if (!f.waiting.length || !f.present.length) throw verr("quranDayNotReady");
        await tx.quranDay.update({ where: { id: day.id }, data: { launchedAt: now, launchedBy: actor.id } });
        return "QURAN DAY LAUNCH";
      }
      case "pause": case "resume":
        if (!!day.pausedAt === (a.action === "pause")) return;
        await tx.quranDay.update({ where: { id: day.id }, data: { pausedAt: a.action === "pause" ? now : null } });
        return `QURAN DAY ${a.action.toUpperCase()}`;
      case "attend": {
        const [known, mine] = await Promise.all([roster(tx), mineOf(tx, actor)]);
        if (a.studentIds.some((id) => !known.some((p) => p.id === id))) throw verr("hafizNotEnrolledInMuddakir");
        if (!a.studentIds.every(mine)) throw aerr("notAuthorizedInMuddakir");
        for (const studentId of a.studentIds) {
          const was = await tx.quranDayAttendance.findUnique({ where: { dayId_studentId: { dayId: day.id, studentId } } });
          if ((was?.status ?? "NONE") === a.status) continue;
          const set = { status: a.status, markedBy: actor.id, markedAt: now, pinnedTo: null, ...(a.status === "PRESENT" ? { arrivedAt: now } : {}) };
          await tx.quranDayAttendance.upsert({ where: { dayId_studentId: { dayId: day.id, studentId } }, create: { dayId: day.id, studentId, ...set }, update: set });
        }
        if (a.status !== "PRESENT") await endTurns(tx, day, { studentId: { in: a.studentIds } }, actor.id, now);
        return;
      }
      case "board": {
        if (!(await workingListeners(tx)).some((l) => l.id === a.listenerId)) throw verr("listenerNotFound");
        const board = await boardOf(tx, day.id, a.listenerId);
        if (a.number && a.number !== board.number) {
          // الرقم عند غيره؟ يتبادلان.
          const other = await tx.quranDayBoard.findUnique({ where: { dayId_number: { dayId: day.id, number: a.number } } });
          await tx.quranDayBoard.update({ where: { id: board.id }, data: { number: -board.number } });
          if (other) await tx.quranDayBoard.update({ where: { id: other.id }, data: { number: board.number } });
          await tx.quranDayBoard.update({ where: { id: board.id }, data: { number: a.number } });
        }
        if (a.status) await setBoard(tx, day, a.listenerId, a.status, actor.id, now);
        return;
      }
      case "send": {
        if (!day.launchedAt) throw verr("quranDayNotReady");
        const f = await floor(tx, day);
        const open = f.progress.get(a.studentId)?.open;
        if (f.marks.find((m) => m.studentId === a.studentId)?.status !== "PRESENT" || !open?.length || !f.present.includes(a.listenerId)) throw verr("quranDayCannotSend");
        if (f.active.some((t) => t.studentId === a.studentId && t.listenerUserId === a.listenerId)) return;
        await endTurns(tx, day, { studentId: a.studentId }, actor.id, now);
        if (f.free.includes(a.listenerId)) await seat(tx, day, a.studentId, a.listenerId, open, now);
        else await tx.quranDayAttendance.update({ where: { dayId_studentId: { dayId: day.id, studentId: a.studentId } }, data: { pinnedTo: a.listenerId } });
        return;
      }
      case "end": return endTurns(tx, day, { studentId: a.studentId }, actor.id, now);
    }
  }, db, now);
}

/** «استراحة» يكمل فيها من عنده ولا يُرسل إليه غيره؛ و«غير حاضر» يعيد من عنده إلى الانتظار. */
async function setBoard(tx: Tx, day: QuranDay, listenerUserId: string, status: BoardStatus, actorId: string, now: Date): Promise<void> {
  await tx.quranDayBoard.update({ where: { dayId_listenerUserId: { dayId: day.id, listenerUserId } }, data: { status } });
  if (status !== "READY") await tx.quranDayAttendance.updateMany({ where: { dayId: day.id, pinnedTo: listenerUserId }, data: { pinnedTo: null } });
  if (status === "OFF") await endTurns(tx, day, { listenerUserId }, actorId, now);
}

export interface LiveBoard {
  listenerId: string; name: string; number: number | null; status: BoardStatus;
  /** من على اللوحة الآن. اسمه null لمشرفٍ ليس الحافظ من حفّاظه. */
  turn: { studentId: string; name: string | null; juzs: number[]; startedAt: string; done: number; total: number } | null;
}
export interface LiveHafiz {
  studentId: string; name: string; status: Attendance; late: boolean; apology: boolean;
  /** أحزاب محفوظه المنتهية من كلّها. */
  done: number; total: number;
  /** أرقام اللوحات التي مرّ عليها، بترتيبها. */
  visited: number[];
  board: number | null;
  /** اللوحة التي ينتظرها بأمر المدير. */
  pinned: number | null;
}
export interface LiveView {
  manage: boolean;
  day: { id: string; openedAt: string; launchedAt: string | null; paused: boolean } | null;
  boards: LiveBoard[]; hafiz: LiveHafiz[];
}

/** لوحة المتابعة: للمدير الكلّ، وللمشرف حفّاظه وحدهم ولوحات المسمّعين. */
export async function liveView(actor: LiveActor, db: PrismaClient = prisma): Promise<LiveView> {
  const day = await liveDay(db);
  if (!day) return { manage: actor.manage, day: null, boards: [], hafiz: [] };
  const [f, mine] = await Promise.all([floor(db, day), mineOf(db, actor)]);
  const asked = await db.quranDayApology.findMany({ where: { status: "ACCEPTED", OR: [{ dayId: null }, { dayId: day.id }] }, select: { studentId: true } });
  const numberOf = (l: string | null | undefined) => f.boards.find((b) => b.listenerUserId === l)?.number ?? null;
  return {
    manage: actor.manage,
    day: { id: day.id, openedAt: day.openedAt.toISOString(), launchedAt: day.launchedAt?.toISOString() ?? null, paused: !!day.pausedAt },
    boards: f.listeners.map((l) => {
      const turn = f.active.find((t) => t.listenerUserId === l.id);
      const part = turn && (f.progress.get(turn.studentId)?.hizbs ?? []).filter((h) => turn.juzs.includes(h.juz));
      return {
        listenerId: l.id, name: l.name, number: numberOf(l.id), status: (f.boards.find((b) => b.listenerUserId === l.id)?.status ?? "OFF") as BoardStatus,
        turn: turn && part ? { studentId: mine(turn.studentId) ? turn.studentId : "", name: (mine(turn.studentId) && f.people.find((p) => p.id === turn.studentId)?.name) || null, juzs: turn.juzs, startedAt: turn.startedAt.toISOString(), done: part.filter((h) => h.closed).length, total: part.length } : null,
      };
    }).sort((a, b) => (a.number ?? 1e6) - (b.number ?? 1e6)),
    hafiz: f.people.filter((p) => mine(p.id)).map((p) => {
      const mark = f.marks.find((m) => m.studentId === p.id), { hizbs } = f.progress.get(p.id)!;
      return {
        studentId: p.id, name: p.name, status: (mark?.status ?? "NONE") as Attendance, apology: asked.some((a) => a.studentId === p.id),
        late: mark?.status === "PRESENT" && !!day.launchedAt && !!mark.arrivedAt && mark.arrivedAt > day.launchedAt,
        done: hizbs.filter((h) => h.closed).length, total: hizbs.length,
        visited: f.turns.filter((t) => t.studentId === p.id && t.heard).map((t) => numberOf(t.listenerUserId) ?? 0),
        board: numberOf(f.active.find((t) => t.studentId === p.id)?.listenerUserId), pinned: numberOf(mark?.pinnedTo),
      };
    }),
  };
}

// ── المسمّع ──

export interface ListenerLive { number: number | null; status: BoardStatus; launched: boolean; paused: boolean; turnId: string | null }

/** لوحة المسمّع ومقطعه الآن. null: اليوم ليس حيّاً، فالمسندون إليه يدويّاً. */
export async function listenerTurn(userId: string, db: PrismaClient = prisma): Promise<{ live: ListenerLive; studentId: string | null; juzs: number[] } | null> {
  const day = await liveDay(db);
  if (!day) return null;
  const [board, turn] = await Promise.all([
    db.quranDayBoard.findUnique({ where: { dayId_listenerUserId: { dayId: day.id, listenerUserId: userId } } }),
    db.quranDayTurn.findFirst({ where: { dayId: day.id, listenerUserId: userId, endedAt: null } }),
  ]);
  return {
    live: { number: board?.number ?? null, status: (board?.status ?? "OFF") as BoardStatus, launched: !!day.launchedAt, paused: !!day.pausedAt, turnId: turn?.id ?? null },
    studentId: turn?.studentId ?? null, juzs: turn?.juzs ?? [],
  };
}

/** المسمّع في لوحته وحدها: ينهي مقطعه فيأتيه التالي، أو يأخذ استراحةً ويعود. الحضور الأوّل يحضّره المشرف. */
export async function listenerAct(userId: string, raw: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const { action, turnId } = (raw ?? {}) as { action?: unknown; turnId?: unknown };
  if (!(await db.muddakirListener.findFirst({ where: { userId, stoppedAt: null }, select: { id: true } }))) throw aerr("listenerOnly");
  if (action !== "finish" && action !== "break" && action !== "back") throw verr("noChangeRequested");
  await change(userId, async (tx, day) => {
    if (action === "finish") return typeof turnId === "string" ? endTurns(tx, day, { id: turnId, listenerUserId: userId }, userId, now) : undefined;
    const board = await tx.quranDayBoard.findUnique({ where: { dayId_listenerUserId: { dayId: day.id, listenerUserId: userId } } });
    if (!board || board.status === "OFF") throw verr("quranDayBoardOff");
    await setBoard(tx, day, userId, action === "break" ? "PAUSED" : "READY", userId, now);
  }, db, now);
}

// ── الحافظ ──

export interface MyTurn {
  launched: boolean;
  /** لوحته الآن ومقطعه. */
  now: { board: number; listener: string; juzs: number[] } | null;
  /** قبله في الانتظار. null: ليس منتظراً. */
  ahead: number | null;
  finished: boolean;
}

/** أين يذهب الحافظ الآن. null: لا يوم حيّاً، أو لم يُحضَّر. */
export async function myTurn(userId: string, db: PrismaClient = prisma): Promise<MyTurn | null> {
  const day = await liveDay(db);
  if (!day) return null;
  const me = await db.student.findUnique({ where: { userId }, select: { id: true } });
  const mark = me && (await db.quranDayAttendance.findUnique({ where: { dayId_studentId: { dayId: day.id, studentId: me.id } } }));
  if (!me || mark?.status !== "PRESENT") return null;
  const f = await floor(db, day);
  const turn = f.active.find((t) => t.studentId === me.id), mine = f.waiting.find((w) => w.id === me.id);
  return {
    launched: !!day.launchedAt,
    now: turn ? { board: f.boards.find((b) => b.listenerUserId === turn.listenerUserId)?.number ?? 0, listener: f.listeners.find((l) => l.id === turn.listenerUserId)?.name ?? "", juzs: turn.juzs } : null,
    // من يسبقه إلى لوحةٍ يجوز له أن يذهب إليها.
    ahead: mine ? f.waiting.filter((w) => w.id !== me.id && (w.visited.length < mine.visited.length || (w.visited.length === mine.visited.length && w.since < mine.since)) && f.present.some((l) => mayVisit(w, l, f.present) && mayVisit(mine, l, f.present))).length : null,
    finished: !turn && !mine,
  };
}
