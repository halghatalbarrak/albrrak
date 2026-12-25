import { MuddakirFaceState, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { foldHizb, type HizbState, liveMarks, MARKS, QURAN_DAY_TYPES, type QuranDayType, toRanges } from "@/lib/muddakir";
import { makkahDayDate } from "@/lib/makkah-day";
import { parsePos } from "@/lib/mushaf/marks";
import { pageOf } from "@/lib/mushaf/pages";
import { aerr } from "./errors";
import { day, validPos } from "./mushaf-mark-store";
import { enrolledHafizIds } from "./muddakir-profile";
import { isListener } from "./muddakir-listeners";
import { type HizbPages, loadHizb } from "./muddakir-order";
import { ATTENDED, closingList, type ClosingRow, isDue, liftIfHeard, owedRows, suspendAbsent } from "./quran-day-absence";

// ═══════════════ «اليوم القرآنيّ» (المرحلة ٢): التسميع ═══════════════
//
// اليوم يفتحه المدير ويغلقه، وضغطات المسمّع أحداثٌ تُضاف ولا تُعدَّل (QuranDayEvent). لا يكتب هذا الملفّ
// في غير جدوليه وسجلّ التدقيق، فلا يتغيّر ورد الحافظ ولا محفوظه. صلاحيّة المدير على المسار.

/** فرق ساعة الجوال عن الخادم المقبول عند الإغلاق أو نقل الحافظ. */
const CLOCK_GRACE_MS = 120_000;
const NOTE_MAX = 500;
const BATCH_MAX = 500;

const openDayOf = (db: PrismaClient) => db.quranDay.findFirst({ where: { closedAt: null } });

/**
 * يفتح اليوم. إن أُغلق يومٌ من نوعه في اليوم نفسه بتوقيت مكّة أُعيد فتحه بما سُجّل فيه، وإلّا فيومٌ جديد.
 * `makeup`: يومٌ تعويضيّ لأصحاب المواعيد. `live`: بالتحضير والتوزيع الحيّ (quran-day-live)، وإلّا فبالإسناد اليدويّ.
 */
export async function openQuranDay(actorId: string, db: PrismaClient = prisma, now: Date = new Date(), makeup = false, live = false): Promise<string> {
  return db.$transaction(async (tx) => {
    const last = await tx.quranDay.findFirst({ orderBy: { openedAt: "desc" } });
    if (last && !last.closedAt) return last.id;
    const same = last && last.makeup === makeup && last.live === live && makkahDayDate(last.openedAt) === makkahDayDate(now);
    const { id } = same
      ? await tx.quranDay.update({ where: { id: last.id }, data: { closedAt: null, closedBy: null } })
      : await tx.quranDay.create({ data: { openedBy: actorId, openedAt: now, makeup, live } });
    await tx.auditLog.create({ data: { action: same ? "UPDATE" : "CREATE", entity: "QuranDay", entityId: id, actorId, label: makeup ? "QURAN DAY MAKEUP OPEN" : "QURAN DAY OPEN" } });
    return id;
  });
}

/** من سيُوقَفون لو أُغلق اليوم الآن. */
export async function closingPreview(db: PrismaClient = prisma): Promise<ClosingRow[]> {
  const day = await openDayOf(db);
  return day ? closingList(db, day) : [];
}

/** يغلق اليوم ويوقف الغائبين الذين أكّدهم المدير (`confirmed`)؛ وإن زاد عليهم أحدٌ لم يُغلق حتّى تُراجع القائمة. */
export async function closeQuranDay(actorId: string, confirmed: readonly string[] = [], db: PrismaClient = prisma, now: Date = new Date()): Promise<number> {
  return db.$transaction(async (tx) => {
    // القفل: ضغطةٌ تصل الآن إمّا تُرى قبل الإيقاف أو ترفعه بعده (recordQuranDay).
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "QuranDay" WHERE "closedAt" IS NULL FOR UPDATE`;
    if (!locked) return 0;
    const day = await tx.quranDay.update({ where: { id: locked.id }, data: { closedAt: now, closedBy: actorId } });
    await tx.quranDayTurn.updateMany({ where: { dayId: day.id, endedAt: null }, data: { endedAt: now, endedBy: actorId } });
    const count = await suspendAbsent(tx, day, actorId, confirmed, now);
    await tx.auditLog.create({ data: { action: "UPDATE", entity: "QuranDay", entityId: day.id, actorId, label: "QURAN DAY CLOSE" } });
    return count;
  }, { timeout: 20_000 });
}

// ── محفوظ الحفّاظ أحزاباً ──

export interface HafizHizb {
  hizb: number; juz: number;
  /** أوّل الحزب. */
  surah: number; ayah: number;
  /** المحفوظ منه بالصفحات. */
  ranges: [number, number][];
}

export async function memorizedHizb(db: PrismaClient | Prisma.TransactionClient, ids: string[]): Promise<{ all: HizbPages[]; of: (id: string) => HafizHizb[] }> {
  const [all, faces] = await Promise.all([
    loadHizb(db),
    db.muddakirFace.findMany({ where: { studentId: { in: ids }, state: { not: MuddakirFaceState.NEW } }, orderBy: { page: "asc" }, select: { studentId: true, page: true } }),
  ]);
  return {
    all,
    of: (id) => {
      const pages = faces.filter((f) => f.studentId === id).map((f) => f.page);
      return all.flatMap(({ hizb, juz, surah, ayah, startPage, endPage }) => {
        const mine = pages.filter((p) => p >= startPage && p <= endPage);
        return mine.length ? [{ hizb, juz, surah, ayah, ranges: toRanges(mine) as [number, number][] }] : [];
      });
    },
  };
}

// ── المسمّع ──

export interface SessionEvent { id: string; hizb: number; type: QuranDayType; targetId: string | null; text: string | null; mine: boolean }
export interface HafizSession { hizbs: HafizHizb[]; events: SessionEvent[] }

/** اليوم المفتوح وجلسات حفّاظٍ بعينهم. الحصر في المسندين على من يستدعيه (listenerView). null: اليوم مغلق. */
export async function openSessions(userId: string, ids: string[], db: PrismaClient = prisma): Promise<{ dayId: string; of: Map<string, HafizSession> } | null> {
  const day = await openDayOf(db);
  if (!day) return null;
  if (!ids.length) return { dayId: day.id, of: new Map() };
  const [hizb, events] = await Promise.all([
    memorizedHizb(db, ids),
    db.quranDayEvent.findMany({ where: { dayId: day.id, studentId: { in: ids } }, orderBy: { seq: "asc" } }),
  ]);
  return {
    dayId: day.id,
    of: new Map(ids.map((id) => [id, {
      hizbs: hizb.of(id),
      events: events.filter((e) => e.studentId === id).map((e) => ({ id: e.id, hizb: e.hizb, type: e.type as QuranDayType, targetId: e.targetId, text: e.text, mine: e.listenerUserId === userId })),
    }])),
  };
}

interface Incoming { id: string; dayId: string; studentId: string; hizb: number; type: QuranDayType; targetId: string | null; text: string | null; occurredAt: Date }

function parse(raw: unknown): Incoming | null {
  const e = (raw ?? {}) as { clientEventId?: unknown; type?: unknown; occurredAt?: unknown; payload?: Record<string, unknown> | null };
  const p = e.payload ?? {};
  const str = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 64;
  const occurredAt = new Date(typeof e.occurredAt === "string" ? e.occurredAt : NaN);
  if (!str(e.clientEventId) || !str(p.dayId) || !str(p.studentId) || !Number.isInteger(p.hizb) || Number.isNaN(occurredAt.getTime())) return null;
  if (!(QURAN_DAY_TYPES as readonly unknown[]).includes(e.type)) return null;
  const type = e.type as QuranDayType;
  const needsTarget = type === "UNDO" || type === "RECOVERED" || type === "MISSED";
  if (needsTarget && !str(p.targetId)) return null;
  return {
    id: e.clientEventId as string, dayId: p.dayId as string, studentId: p.studentId as string, hizb: p.hizb as number, type, occurredAt,
    targetId: needsTarget ? (p.targetId as string) : null,
    // مع «خطأ» و«شكّ»: موضعه على المصحف «سورة:آية:كلمة» إن ظُلِّل.
    text: type === "NOTE" ? (typeof p.text === "string" ? p.text.trim().slice(0, NOTE_MAX) : "")
      : (type === "ERROR" || type === "DOUBT") && typeof p.text === "string" && parsePos(p.text) ? p.text : null,
  };
}

/**
 * يستقبل ضغطات المسمّع. إعادة الإرسال لا تكرّر. تُقبل الضغطة المتأخّرة إن وقعت واليوم مفتوحٌ والحافظ مسندٌ
 * إليه، ولو أُغلق اليوم أو نُقل الحافظ بعدها. وما لا يُقبل يُعاد معرّفه، فلا يعلق طابور الجهاز بسببه.
 */
export async function recordQuranDay(userId: string, raw: unknown[], db: PrismaClient = prisma): Promise<{ rejected: string[] }> {
  if (!(await isListener(userId, db))) throw aerr("listenerOnly");
  const rejected: string[] = [];
  const events: Incoming[] = [];
  for (const [i, r] of raw.entries()) {
    const e = i < BATCH_MAX ? parse(r) : null;
    if (e) events.push(e);
    else rejected.push(String((r as { clientEventId?: unknown } | null)?.clientEventId ?? ""));
  }
  if (!events.length) return { rejected };
  // العلامات قبل ما يشير إليها، ولو اختلط ترتيب الدفعة.
  events.sort((a, b) => Number(!!a.targetId) - Number(!!b.targetId));
  const ids = [...new Set(events.map((e) => e.studentId))];
  const [days, assigned, turns, hizb, stored] = await Promise.all([
    db.quranDay.findMany({ where: { id: { in: events.map((e) => e.dayId) } } }),
    db.muddakirListening.findMany({ where: { listenerUserId: userId, studentId: { in: ids } } }),
    db.quranDayTurn.findMany({ where: { listenerUserId: userId, studentId: { in: ids }, dayId: { in: events.map((e) => e.dayId) } } }),
    memorizedHizb(db, ids),
    db.quranDayEvent.findMany({ where: { id: { in: events.flatMap((e) => (e.targetId ? [e.targetId] : [])) } } }),
  ]);
  const hizbOf = new Map(ids.map((id) => [id, new Set(hizb.of(id).map((h) => h.hizb))]));
  const targets = new Map<string, Incoming & { by: string }>(stored.map((t) => [t.id, { ...t, type: t.type as QuranDayType, by: t.listenerUserId }]));
  const before = (e: Incoming, end: Date | null) => !end || e.occurredAt.getTime() <= end.getTime() + CLOCK_GRACE_MS;

  const accepted = events.filter((e) => {
    const day = days.find((d) => d.id === e.dayId);
    const target = e.targetId ? targets.get(e.targetId) : null;
    const sameHizb = target && target.dayId === e.dayId && target.studentId === e.studentId && target.hizb === e.hizb;
    const ok = !!day && before(e, day.closedAt)
      // في التوزيع الحيّ: مقطعٌ له عند هذا المسمّع فيه هذا الجزء. وفي غيره: مسندٌ إليه.
      && (day.live ? turns.some((x) => x.dayId === day.id && x.studentId === e.studentId && x.juzs.includes(Math.ceil(e.hizb / 2)) && before(e, x.endedAt))
        : assigned.some((a) => a.studentId === e.studentId && before(e, a.endedAt)))
      && hizbOf.get(e.studentId)!.has(e.hizb)
      // التراجع عن ضغطات المسمّع نفسه وحدها؛ وحسم الشكّ لمن أُسند إليه الحافظ ولو بدأه غيره.
      && (e.type !== "UNDO" || (!!sameHizb && target.by === userId && (MARKS as readonly string[]).includes(target.type)))
      && ((e.type !== "RECOVERED" && e.type !== "MISSED") || (!!sameHizb && target.type === "DOUBT"));
    if (ok) targets.set(e.id, { ...e, by: userId }); else rejected.push(e.id);
    return ok;
  });
  const dayIds = [...new Set(accepted.map((e) => e.dayId))];
  if (accepted.length) await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "QuranDay" WHERE "id" = ANY(${dayIds}) FOR SHARE`;
    await tx.quranDayEvent.createMany({ data: accepted.map((e) => ({ ...e, listenerUserId: userId })), skipDuplicates: true });
    await markHeard(tx, accepted, userId);
    await liftIfHeard(tx, dayIds, ids, userId);
  });
  return { rejected };
}

/** مواضع المصحف من ضغطات المسمّع: «شكّ» تردّد، ومن لم يستدرك فخطأ، والتراجع يزيلها. */
async function markHeard(tx: Prisma.TransactionClient, events: Incoming[], by: string): Promise<void> {
  const data = events.flatMap((e) => {
    const pos = e.type === "ERROR" || e.type === "DOUBT" ? parsePos(e.text) : null;
    return pos && validPos(pos) ? [{ id: `qd-${e.id}`, refId: e.id, studentId: e.studentId, source: "QURAN_DAY", kind: e.type === "ERROR" ? "ERROR" : "HESITATION", ...pos, page: pageOf(pos.surah, pos.ayah), date: day(makkahDayDate(e.occurredAt)), recordedBy: by }] : [];
  });
  if (data.length) await tx.mushafMark.createMany({ data, skipDuplicates: true });
  const refs = (type: QuranDayType) => events.flatMap((e) => (e.type === type && e.targetId ? [e.targetId] : []));
  const missed = refs("MISSED"), undone = refs("UNDO");
  if (missed.length) await tx.mushafMark.updateMany({ where: { refId: { in: missed } }, data: { kind: "ERROR" } });
  if (undone.length) await tx.mushafMark.updateMany({ where: { refId: { in: undone }, removedAt: null }, data: { removedAt: new Date() } });
}

// ── تقرير المدير ──

export interface ReportHizb extends Omit<HizbState, "pending"> { hizb: number; juz: number; surah: number; ayah: number; pending: boolean; listeners: string[] }
export interface QuranDayReport {
  days: { id: string; openedAt: string; closedAt: string | null; makeup: boolean; live: boolean }[];
  /** من حان موعدهم التعويضيّ. */
  makeupDue: number;
  dayId: string | null;
  hafiz: { studentId: string; name: string; listener: string | null; hizbs: ReportHizb[] }[];
}

/** لكلّ حافظٍ أُسند أو سُمّع له في اليوم: كلّ أحزاب محفوظه. بلا `dayId` ⟵ آخر يوم. */
export async function quranDayReport(dayId: string | null, db: PrismaClient = prisma): Promise<QuranDayReport> {
  const days = await db.quranDay.findMany({ orderBy: { openedAt: "desc" } });
  const day = days.find((d) => d.id === dayId) ?? days[0];
  const list = days.map((d) => ({ id: d.id, openedAt: d.openedAt.toISOString(), closedAt: d.closedAt?.toISOString() ?? null, makeup: d.makeup, live: d.live }));
  const today = makkahDayDate(new Date());
  const makeupDue = (await owedRows(db)).filter((o) => isDue(o, today)).length;
  if (!day) return { days: list, dayId: null, makeupDue, hafiz: [] };
  const [events, assigned, enrolled, came] = await Promise.all([
    db.quranDayEvent.findMany({ where: { dayId: day.id }, orderBy: { seq: "asc" } }),
    day.live ? db.quranDayTurn.findMany({ where: { dayId: day.id }, orderBy: { seq: "asc" } }) : db.muddakirListening.findMany({
      where: { ...(day.closedAt ? { startedAt: { lte: day.closedAt } } : {}), OR: [{ endedAt: null }, ...(day.closedAt ? [{ endedAt: { gt: day.closedAt } }] : [])] },
      orderBy: { startedAt: "asc" },
    }),
    enrolledHafizIds(db),
    db.quranDayAttendance.findMany({ where: { dayId: day.id, status: { in: [...ATTENDED] } }, select: { studentId: true } }),
  ]);
  const heard = new Set([...events, ...came].map((e) => e.studentId));
  const ids = [...new Set([...heard, ...assigned.map((a) => a.studentId).filter((id) => enrolled.has(id))])];
  const [students, users, hizb] = await Promise.all([
    db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: [...events, ...assigned].map((x) => x.listenerUserId) } }, select: { id: true, nameAsInId: true } }),
    memorizedHizb(db, ids),
  ]);
  const nameOf = new Map(users.map((u) => [u.id, u.nameAsInId]));
  return {
    days: list, dayId: day.id, makeupDue,
    hafiz: students.map((s) => {
      const mine = events.filter((e) => e.studentId === s.id).map((e) => ({ ...e, type: e.type as QuranDayType }));
      const shown = new Set([...hizb.of(s.id), ...mine].map((h) => h.hizb));
      const holder = assigned.filter((a) => a.studentId === s.id).at(-1);
      return {
        studentId: s.id, name: s.user.nameAsInId, listener: holder ? nameOf.get(holder.listenerUserId) ?? null : null,
        hizbs: hizb.all.filter((h) => shown.has(h.hizb)).map(({ hizb: no, juz, surah, ayah }) => {
          const of = mine.filter((e) => e.hizb === no);
          const state = foldHizb(of);
          return { hizb: no, juz, surah, ayah, ...state, pending: !!state.pending, listeners: [...new Set(liveMarks(of).map((e) => nameOf.get(e.listenerUserId) ?? ""))].filter(Boolean) };
        }),
      };
    }).sort((a, b) => a.name.localeCompare(b.name, "ar")),
  };
}
