/**
 * الفترة التجريبية في مُدَّكِر (MUDDAKIR_RULES §٢٠): ترحيب الشيخ، ورفيق البداية، والخريطة، ورسالته لنفسه،
 * والسؤال الأسبوعيّ، والشهادة. كلّها تُشتقّ عند الطلب، فلا مهمّة دوريّة.
 *
 * الخصوصيّة: الرسالة لا تخرج إلّا لصاحبها بحسابه هو، والرفيق لا يصله من المستجدّ إلّا اسمه وما كتبه له.
 */
import { randomUUID } from "node:crypto";
import { BadgeConditionKind, MuddakirPhase, Prisma, type MuddakirTrial, type PrismaClient } from "@prisma/client";

import { newestFirst } from "@/lib/date-order";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import type { Actor } from "./auth";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { muddakirDayMarks, studentStreak } from "./gamification/day-marks";
import { evaluateBadges } from "./gamification/evaluator";
import { activeHafizIds, enrolledHafizIds, muddakirProgramId } from "./muddakir-profile";
import { supervisedIds } from "./muddakir-scope";
import { muddakirCaps } from "./muddakir-staff";
import { getStageProgress } from "./muddakir-stages";
import { chatId, dayAt, endTrial, inTrialIds, liveTrial, TRIAL_DAYS, TRIAL_DAYS_KEY, trialDays } from "./muddakir-trial-period";
import { ownStudent, textOf } from "./quran-day-absence";
import { setProgramSetting } from "./settings";

type Who = Pick<Actor, "id" | "impersonating">;

const DAY = 86_400_000;
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((dayAt(to).getTime() - dayAt(from).getTime()) / DAY);
const STATION = 10; // المحطّة القريبة عشرة أوجه (نصف جزء): عشرة أيّامٍ على الأكثر، فهي دائماً خلال أسبوعين
const FIRST_ASK = 4; // أوّل سؤالٍ في يومه الخامس بعد أن يجرّب الورد، ثمّ كلّ سبعة أيّام
const BREAK_DAYS = 3;
const LETTER_MAX = 1000;
const AUDIO_MAX = 4 * 1024 * 1024; // دون حدّ الطلب والردّ في الاستضافة (4.5)

export const TRIAL_ANSWERS = ["EASY", "MEDIUM", "HEAVY"] as const;
export type TrialAnswer = (typeof TRIAL_ANSWERS)[number];

const assertSelf = (who: Who) => { if (who.impersonating) throw aerr("chatOwnAccountOnly"); };
const isLive = (t: MuddakirTrial, today: string) => !t.endedAt && iso(t.startsOn) <= today && today <= iso(t.endsOn);

// ─────────── المستجدّ ───────────

export interface TrialRoad { stage: number; memorized: number; total: number; near: { faces: number; left: number; days: number } | null }
export interface TrialView {
  /** من 1. */
  day: number; days: number; endsOn: string;
  welcomeHeard: boolean;
  road: TrialRoad;
  /** أيّام «أوّل أسبوعٍ كامل». */
  week: number;
  /** رقم السؤال المطلوب الآن، أو null. */
  question: number | null;
  companion: { chat: string; name: string; fresh: number } | null;
}
export interface MyTrial {
  /** null: ليس في فترةٍ تجريبية الآن. */
  trial: TrialView | null;
  welcomeId: string | null;
  /** لصاحبها وحده. `show`: انقطع ثلاثة أيّام. */
  letter: { text: string | null; show: boolean } | null;
  certificateId: string | null;
  /** مستجدّون هو رفيقهم: الاسم وحده. */
  companionOf: { chat: string; name: string; fresh: number; remind: boolean }[];
}

export function nearStation(p: { stage: number; memorized: number; total: number }, track: number): TrialRoad {
  const faces = Math.min(p.total, (Math.floor(p.memorized / STATION) + 1) * STATION), left = faces - p.memorized;
  return { ...p, near: left > 0 ? { faces, left, days: Math.ceil(left / Math.max(1, track)) } : null };
}

/** آخر ثلاثة أيّامٍ قبل اليوم بلا وردٍ ولا عذر، ولم يُتمّ اليوم. وما قبل أوّل سجلٍّ له يُحسب من بدء فترته. */
export function brokeOff(marks: readonly { date: string; status: string }[], startedOn: string, today: string): boolean {
  const by = new Map(marks.map((m) => [m.date, m.status]));
  if (by.get(today) === "COMPLETE") return false;
  let missed = 0;
  for (let d = iso(new Date(dayAt(today).getTime() - DAY)); d >= startedOn; d = iso(new Date(dayAt(d).getTime() - DAY))) {
    const s = by.get(d) ?? "SHORTFALL";
    if (s === "EXCUSED") continue;
    if (s !== "SHORTFALL") return false;
    if (++missed === BREAK_DAYS) return true;
  }
  return false;
}

/** رقم السؤال القائم: رقم يوم فتحه، فلا يلتبس سؤال فترةٍ بأخرى أُعيد بدؤها. null قبل أوّل سؤال. */
export function questionNo(startsOn: string, today: string): number | null {
  const week = Math.floor((daysBetween(startsOn, today) - FIRST_ASK) / 7);
  return week < 0 ? null : daysBetween("1970-01-01", startsOn) + FIRST_ASK + week * 7;
}

async function namesOf(db: PrismaClient, studentIds: string[]): Promise<Map<string, string>> {
  const rows = await db.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, user: { select: { nameAsInId: true } } } });
  return new Map(rows.map((r) => [r.id, r.user.nameAsInId]));
}
const latestWelcome = (db: PrismaClient) => db.muddakirWelcome.findFirst({ where: { removedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } });

/** ما لم يقرأه في كلّ محادثة. */
async function freshIn(db: PrismaClient, conversationIds: string[], readerId: string): Promise<Map<string, number>> {
  const rows = await db.message.findMany({ where: { conversationId: { in: conversationIds }, senderId: { not: readerId } }, select: { id: true, conversationId: true } });
  const read = new Set((await db.messageRead.findMany({ where: { userId: readerId, messageId: { in: rows.map((r) => r.id) } }, select: { messageId: true } })).map((r) => r.messageId));
  const out = new Map<string, number>();
  for (const r of rows) if (!read.has(r.id)) out.set(r.conversationId, (out.get(r.conversationId) ?? 0) + 1);
  return out;
}

/** تصدر مرّةً واحدة بعد آخر يوم، حين يفتح صفحته. ومن أُنهيت فترته قبل وقتها لا شهادة له. */
async function certificateOf(db: PrismaClient, t: MuddakirTrial, today: string, write: boolean): Promise<string | null> {
  if (t.certificateId || t.endedAt || today <= iso(t.endsOn) || !write) return t.certificateId;
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ certificateId: string | null }[]>`SELECT "certificateId" FROM "MuddakirTrial" WHERE "id" = ${t.id} FOR UPDATE`;
    if (!row || row.certificateId) return row?.certificateId ?? null; // صفحتان معاً: شهادةٌ واحدة
    const { id } = await tx.certificate.create({ data: { studentId: t.studentId, template: "MUDDAKIR_TRIAL", verifyToken: randomUUID() }, select: { id: true } });
    await tx.muddakirTrial.update({ where: { id: t.id }, data: { certificateId: id } });
    await emitEvent(tx, { type: "MUDDAKIR_TRIAL_COMPLETED", subjectType: "Student", subjectId: t.studentId, actorId: null, payload: { certificateId: id } });
    return id;
  });
}

async function viewOf(db: PrismaClient, t: MuddakirTrial, who: Who, track: number, today: string, now: Date): Promise<TrialView> {
  const no = questionNo(iso(t.startsOn), today);
  const [progress, streak, answered, companions, badge] = await Promise.all([
    getStageProgress(t.studentId, db), studentStreak(t.studentId, db, now),
    no === null ? null : db.muddakirTrialAnswer.findUnique({ where: { studentId_weekNo: { studentId: t.studentId, weekNo: no } }, select: { id: true } }),
    t.companionId ? namesOf(db, [t.companionId]) : null,
    db.badgeDefinition.findFirst({ where: { kind: BadgeConditionKind.FIRST_WEEK_COMPLETE, active: true }, select: { id: true } }),
  ]);
  if (streak.longest >= 7 && badge && !who.impersonating && !(await db.badgeGrant.findUnique({ where: { studentId_badgeDefId: { studentId: t.studentId, badgeDefId: badge.id } }, select: { id: true } })))
    await evaluateBadges(db, t.studentId, now);
  const chat = t.companionId ? chatId(t.id, t.companionId) : null;
  const { stage, memorized, total } = progress;
  return {
    day: daysBetween(iso(t.startsOn), today) + 1, days: daysBetween(iso(t.startsOn), iso(t.endsOn)) + 1, endsOn: iso(t.endsOn),
    welcomeHeard: !!t.welcomeHeardAt, road: nearStation({ stage, memorized, total }, track), week: Math.min(7, streak.longest),
    question: answered ? null : no,
    companion: chat ? { chat, name: companions!.get(t.companionId!) ?? "", fresh: who.impersonating ? 0 : (await freshIn(db, [chat], who.id)).get(chat) ?? 0 } : null,
  };
}

/** من يرافقهم، وتذكيره كلّ أسبوعٍ منذ اختياره إلى أن يكتب فيه. */
async function companionOf(db: PrismaClient, studentId: string, who: Who, today: string, now: Date): Promise<MyTrial["companionOf"]> {
  const enrolled = await enrolledHafizIds(db);
  const rows = (await db.muddakirTrial.findMany({ where: { ...liveTrial(now), companionId: studentId }, orderBy: { startsOn: "desc" } })).filter((t) => enrolled.has(t.studentId));
  if (!rows.length) return [];
  const chats = rows.map((t) => chatId(t.id, studentId));
  const [names, fresh, mine] = await Promise.all([
    namesOf(db, rows.map((t) => t.studentId)), who.impersonating ? new Map<string, number>() : freshIn(db, chats, who.id),
    db.message.findMany({ where: { conversationId: { in: chats }, senderId: who.id }, select: { conversationId: true, createdAt: true } }),
  ]);
  return rows.map((t, i) => {
    const since = t.companionSince ? iso(t.companionSince) : today;
    const week = iso(new Date(dayAt(since).getTime() + Math.floor(daysBetween(since, today) / 7) * 7 * DAY));
    return { chat: chats[i]!, name: names.get(t.studentId) ?? "", fresh: fresh.get(chats[i]!) ?? 0, remind: !mine.some((m) => m.conversationId === chats[i] && makkahDayDate(m.createdAt) >= week) };
  });
}

export async function myTrial(who: Who, db: PrismaClient = prisma, now: Date = new Date()): Promise<MyTrial> {
  const studentId = await ownStudent(who.id, db), today = makkahDayDate(now);
  const [t, profile, welcome, friends] = await Promise.all([
    db.muddakirTrial.findUnique({ where: { studentId } }), db.muddakirProfile.findUnique({ where: { studentId }, select: { track: true, phase: true } }),
    latestWelcome(db), companionOf(db, studentId, who, today, now),
  ]);
  if (!t || !profile) return { trial: null, welcomeId: null, letter: null, certificateId: null, companionOf: friends };
  const live = isLive(t, today);
  const show = !!t.letter && !who.impersonating && profile.phase === MuddakirPhase.MEMORIZE && brokeOff(await muddakirDayMarks(studentId, db, today), iso(t.startsOn), today);
  return {
    trial: live ? await viewOf(db, t, who, profile.track, today, now) : null,
    welcomeId: live || t.welcomeHeardAt ? welcome?.id ?? null : null,
    letter: who.impersonating || (!live && !t.letter) ? null : { text: t.letter, show },
    certificateId: await certificateOf(db, t, today, !who.impersonating),
    companionOf: friends,
  };
}

async function liveOwn(who: Who, db: PrismaClient, now: Date): Promise<MuddakirTrial> {
  assertSelf(who);
  const t = await db.muddakirTrial.findFirst({ where: { ...liveTrial(now), studentId: await ownStudent(who.id, db) } });
  if (!t) throw verr("trialNotFound");
  return t;
}

export async function heardWelcome(who: Who, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const t = await liveOwn(who, db, now);
  if (!t.welcomeHeardAt) await db.muddakirTrial.update({ where: { id: t.id }, data: { welcomeHeardAt: now } });
}

/** نصٌّ فارغ يمحوها. ولا يُكتب منها شيءٌ في سجلّ الأحداث. وله تعديلها ومحوها بعد فترته. */
export async function writeLetter(who: Who, text: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  assertSelf(who);
  const studentId = await ownStudent(who.id, db), letter = typeof text === "string" ? text.trim() : "";
  if (letter.length > LETTER_MAX) throw verr("trialLetterLong");
  const { count } = await db.muddakirTrial.updateMany({ where: { studentId }, data: { letter: letter || null, letterAt: letter ? now : null } });
  if (!count) throw verr("trialNotFound");
}

export async function answerWeek(who: Who, answer: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (!TRIAL_ANSWERS.includes(answer as TrialAnswer)) throw verr("trialAnswerInvalid");
  const t = await liveOwn(who, db, now), weekNo = questionNo(iso(t.startsOn), makkahDayDate(now));
  if (weekNo === null) throw verr("trialAnswerInvalid");
  await db.muddakirTrialAnswer.createMany({ data: [{ studentId: t.studentId, weekNo, answer: answer as TrialAnswer, answeredAt: now }], skipDuplicates: true });
}

// ─────────── المحادثة ───────────

export interface TrialChat { name: string; lines: { id: string; at: string; mine: boolean; body: string }[] }

/** للمستجدّ ورفيقه الحاليّ وحدهما، ما دامت الفترة سارية. */
async function openChat(who: Who, chat: unknown, db: PrismaClient, now: Date) {
  assertSelf(who);
  const me = await ownStudent(who.id, db);
  const rows = await db.muddakirTrial.findMany({ where: { ...liveTrial(now), companionId: { not: null }, OR: [{ studentId: me }, { companionId: me }] } });
  const t = rows.find((x) => chatId(x.id, x.companionId!) === chat);
  if (!t) throw verr("chatNotFound");
  return { id: chat as string, other: t.studentId === me ? t.companionId! : t.studentId };
}

export async function readTrialChat(who: Who, chat: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<TrialChat> {
  const { id, other } = await openChat(who, chat, db, now);
  const [names, lines] = await Promise.all([namesOf(db, [other]), db.message.findMany({ where: { conversationId: id }, orderBy: { createdAt: "asc" } })]);
  const theirs = lines.filter((l) => l.senderId !== who.id);
  if (theirs.length) await db.messageRead.createMany({ data: theirs.map((l) => ({ messageId: l.id, userId: who.id })), skipDuplicates: true });
  return { name: names.get(other) ?? "", lines: lines.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), mine: l.senderId === who.id, body: l.body })) };
}

export async function sendTrialChat(who: Who, chat: unknown, text: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const { id, other } = await openChat(who, chat, db, now), body = textOf(text, "chatTextRequired");
  const { userId } = await db.student.findUniqueOrThrow({ where: { id: other }, select: { userId: true } });
  await db.$transaction(async (tx) => {
    await tx.conversation.upsert({ where: { id }, create: { id, lastMessageAt: now }, update: { lastMessageAt: now } });
    await tx.conversationMember.createMany({ data: [who.id, userId].map((u) => ({ conversationId: id, userId: u })), skipDuplicates: true });
    await tx.message.create({ data: { conversationId: id, senderId: who.id, body, createdAt: now } });
  });
}

// ─────────── تنبيه المشرف ───────────

export interface HeavyAlert { id: string; name: string; on: string }

/** «ثقيل» من حفّاظه، والنائب في مدّته، إلى أن يضغط أحدهما «علمت». */
export async function heavyAlerts(supervisorId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<HeavyAlert[]> {
  const enrolled = await enrolledHafizIds(db), ids = (await supervisedIds(db, supervisorId, now)).filter((id) => enrolled.has(id));
  const rows = await db.muddakirTrialAnswer.findMany({ where: { studentId: { in: ids }, answer: "HEAVY", seenAt: null } });
  const names = await namesOf(db, rows.map((r) => r.studentId));
  return newestFirst(rows, (r) => r.answeredAt.toISOString()).map((r) => ({ id: r.id, name: names.get(r.studentId) ?? "", on: makkahDayDate(r.answeredAt) }));
}

/** للمشرف في حفّاظه، ولمدير البرنامج في أيّ حافظ، ومنهم من لا مشرف له. */
export async function seeHeavy(actor: Pick<Actor, "id" | "roles">, id: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (typeof id !== "string" || !id) throw verr("idRequired");
  const mine = (await muddakirCaps(db, actor)).manage ? {} : { studentId: { in: await supervisedIds(db, actor.id, now) } };
  await db.muddakirTrialAnswer.updateMany({ where: { id, seenAt: null, ...mine }, data: { seenAt: now, seenBy: actor.id } });
}

// ─────────── الإدارة ───────────

export interface TrialRow {
  studentId: string; name: string; supervisor: string | null; startsOn: string; endsOn: string;
  state: "live" | "done" | "ended";
  companion: { id: string; name: string } | null;
  /** من يصلح رفيقاً له: حافظٌ سابق من جنسه. */
  options: string[];
  answers: { id: string; answer: TrialAnswer; on: string; seen: boolean }[];
}
export interface TrialPage {
  days: number; limits: { min: number; max: number };
  welcome: { id: string; at: string } | null;
  rows: TrialRow[];
  /** أسماء من يصلحون رفقاء. */
  companions: { id: string; name: string }[];
  /** حفّاظٌ بلا فترة، يبدؤها المدير لهم إن شاء. */
  others: { id: string; name: string }[];
}

const byName = <T extends { name: string }>(rows: T[]): T[] => rows.sort((a, b) => a.name.localeCompare(b.name, "ar"));

export async function trialPage(db: PrismaClient = prisma, now: Date = new Date()): Promise<TrialPage> {
  const today = makkahDayDate(now);
  const [programId, enrolled, active, welcome, trials] = await Promise.all([muddakirProgramId(db), enrolledHafizIds(db), activeHafizIds(db), latestWelcome(db), db.muddakirTrial.findMany()]);
  const ids = [...enrolled];
  const [days, students, links, answers] = await Promise.all([
    trialDays(programId, db),
    db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, user: { select: { nameAsInId: true, gender: true, isActive: true } } } }),
    db.muddakirSupervision.findMany({ where: { endedAt: null, studentId: { in: ids } }, select: { studentId: true, supervisorId: true } }),
    db.muddakirTrialAnswer.findMany({ where: { studentId: { in: ids } } }),
  ]);
  const supervisors = new Map((await db.user.findMany({ where: { id: { in: links.map((l) => l.supervisorId) } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]));
  const of = new Map(students.map((s) => [s.id, s])), name = (id: string) => of.get(id)?.user.nameAsInId ?? "—";
  const live = new Set(trials.filter((t) => isLive(t, today)).map((t) => t.studentId));
  const companions = byName(students.filter((s) => active.has(s.id) && s.user.isActive && !live.has(s.id)).map((s) => ({ id: s.id, name: s.user.nameAsInId })));
  const state = (t: MuddakirTrial): TrialRow["state"] => (t.endedAt ? "ended" : live.has(t.studentId) ? "live" : "done");
  const rows = newestFirst(trials.filter((t) => of.has(t.studentId)), (t) => t.createdAt.toISOString());
  return {
    days, limits: { min: TRIAL_DAYS.min, max: TRIAL_DAYS.max }, welcome: welcome && { id: welcome.id, at: welcome.createdAt.toISOString() }, companions,
    rows: [...rows.filter((t) => live.has(t.studentId)), ...rows.filter((t) => !live.has(t.studentId))].map((t) => ({
      studentId: t.studentId, name: name(t.studentId), supervisor: supervisors.get(links.find((l) => l.studentId === t.studentId)?.supervisorId ?? "") ?? null,
      startsOn: iso(t.startsOn), endsOn: iso(t.endsOn), state: state(t),
      companion: t.companionId ? { id: t.companionId, name: name(t.companionId) } : null,
      options: companions.filter((c) => of.get(c.id)!.user.gender === of.get(t.studentId)!.user.gender).map((c) => c.id),
      answers: newestFirst(answers.filter((a) => a.studentId === t.studentId), (a) => a.answeredAt.toISOString()).map((a) => ({ id: a.id, answer: a.answer as TrialAnswer, on: makkahDayDate(a.answeredAt), seen: !!a.seenAt })),
    })),
    others: byName(students.filter((s) => !live.has(s.id) && !trials.some((t) => t.studentId === s.id && !t.endedAt)).map((s) => ({ id: s.id, name: s.user.nameAsInId }))),
  };
}

export async function countTrials(db: PrismaClient = prisma): Promise<number> {
  const enrolled = await enrolledHafizIds(db);
  return [...(await inTrialIds(db))].filter((id) => enrolled.has(id)).length;
}

export interface TrialAction { action?: unknown; studentId?: unknown; companionId?: unknown; days?: unknown; id?: unknown }

export async function manageTrial(actorId: string, b: TrialAction, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const programId = await muddakirProgramId(db);
  if (b.action === "days") {
    if (typeof b.days !== "number" || !Number.isInteger(b.days) || b.days < TRIAL_DAYS.min || b.days > TRIAL_DAYS.max) throw verr("trialDaysRange");
    return setProgramSetting({ programId, key: TRIAL_DAYS_KEY, value: b.days, actorId }, db);
  }
  if (b.action === "unwelcome") { await db.muddakirWelcome.updateMany({ where: { removedAt: null }, data: { removedAt: now } }); return; }
  const studentId = b.studentId;
  if (typeof studentId !== "string" || !(await enrolledHafizIds(db)).has(studentId)) throw verr("hafizNotEnrolledInMuddakir");
  const log = async (type: string, payload: Prisma.InputJsonObject = {}) => { await emitEvent(db, { type, subjectType: "Student", subjectId: studentId, actorId, payload }); };
  if (b.action === "start") {
    const startsOn = dayAt(makkahDayDate(now)), endsOn = new Date(startsOn.getTime() + ((await trialDays(programId, db)) - 1) * DAY);
    const old = await db.muddakirTrial.findUnique({ where: { studentId } });
    if (old && !old.endedAt) throw verr("trialExists");
    const fresh = { startsOn, endsOn, endedAt: null, endedBy: null, companionId: null, companionSince: null };
    await db.muddakirTrial.upsert({ where: { studentId }, create: { studentId, ...fresh }, update: fresh });
    return log("MUDDAKIR_TRIAL_STARTED");
  }
  const t = await db.muddakirTrial.findFirst({ where: { ...liveTrial(now), studentId } });
  if (!t) throw verr("trialNotFound");
  if (b.action === "end") { await endTrial(studentId, actorId, db, now); return log("MUDDAKIR_TRIAL_ENDED"); }
  if (b.action !== "companion") throw verr("trialNotFound");
  const companionId = typeof b.companionId === "string" && b.companionId ? b.companionId : null;
  if (companionId === t.companionId) return;
  if (companionId) {
    const two = await db.student.findMany({ where: { id: { in: [studentId, companionId] }, deletedAt: null }, select: { id: true, user: { select: { gender: true, isActive: true } } } });
    const [he, him] = [studentId, companionId].map((id) => two.find((s) => s.id === id));
    if (!he || !him?.user.isActive || companionId === studentId || he.user.gender !== him.user.gender || !(await activeHafizIds(db)).has(companionId) || (await inTrialIds(db, now)).has(companionId)) throw verr("trialCompanionInvalid");
  }
  await db.muddakirTrial.update({ where: { id: t.id }, data: { companionId, companionSince: companionId ? dayAt(makkahDayDate(now)) : null } });
  await log("MUDDAKIR_TRIAL_COMPANION", { companionId });
}

// ─────────── صوت الشيخ ───────────

/** بمحتوى الملفّ لا باسمه. mp3 وm4a وحدهما: يعملان في الآيفون والأندرويد معاً. */
export function audioMime(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b.toString("latin1", 0, 3) === "ID3") return "audio/mpeg";
  if (b.toString("latin1", 4, 8) === "ftyp") return "audio/mp4";
  return b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x06) !== 0 ? "audio/mpeg" : null;
}

export async function uploadWelcome(actorId: string, file: Buffer, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ id: string }> {
  if (file.length > AUDIO_MAX) throw verr("trialAudioSize");
  const mime = audioMime(file);
  if (!mime) throw verr("trialAudioType");
  return db.$transaction(async (tx) => {
    await tx.muddakirWelcome.updateMany({ where: { removedAt: null }, data: { removedAt: now } });
    const row = await tx.muddakirWelcome.create({ data: { audio: new Uint8Array(file), mime, createdBy: actorId }, select: { id: true } });
    await emitEvent(tx, { type: "MUDDAKIR_WELCOME_SET", subjectType: "Program", subjectId: await muddakirProgramId(tx), actorId, payload: { id: row.id } });
    return row;
  });
}

/** يُطلب بوسم الصوت، فلا رمز دخولٍ معه: معرّفه عشوائيّ. والآيفون لا يشغّله بلا أجزاء (Range). */
export async function welcomeAudio(id: string, range: string | null, db: PrismaClient = prisma): Promise<Response> {
  const row = await db.muddakirWelcome.findFirst({ where: { id, removedAt: null } });
  if (!row) return new Response(null, { status: 404 });
  const audio = Buffer.from(row.audio), size = audio.length, m = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  const headers: Record<string, string> = { "content-type": row.mime, "accept-ranges": "bytes", "cache-control": "private, max-age=86400" };
  if (!m || (!m[1] && !m[2])) return new Response(new Uint8Array(audio), { headers: { ...headers, "content-length": String(size) } });
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(new Uint8Array(audio.subarray(start, end + 1)), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) } });
}
