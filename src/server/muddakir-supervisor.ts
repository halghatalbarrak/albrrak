import {
  MuddakirDayStatus,
  MuddakirErrorSource,
  MuddakirFaceState,
  PointGrantSource,
  Role,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { juzBoundsFromHizb, makkahDayBounds, makkahDayDate, type HizbRow } from "@/lib/muddakir";

import { emitEvent } from "./events";
import { reverseDailyWeek, settleDaily } from "./points-daily";
import { verr, aerr } from "./errors";
import { getProgramSetting } from "./settings";
import { activeHafizIds, muddakirProgramId } from "./muddakir-profile";
import {
  applyDueTrackChange,
  dateVal,
  dayShift,
  isoOf,
  latestTrackRequest,
  loadDayEngineSettings,
  markFaceHeard,
  transitionReviewStates,
} from "./muddakir-day";
import { getStageProgress, type StageProgress } from "./muddakir-stages";
import { getWardView, raiseDegree as wardRaiseDegree, type RaiseResult } from "./muddakir-ward";
import { deputyLinks, supervisedIds } from "./muddakir-scope";
import { muddakirCaps } from "./muddakir-staff";

// ═══════════════ مُدَّكِر — المشرف واللقاء الأسبوعيّ (المرحلة ٦) ═══════════════
//
// §٦: يفتح المشرف حافظاً فيرى أوجه أسبوعه، يعلّمها «سُمِع» (HEARD ثمّ IN_REVIEW إن تجاوزت نافذة
// الربط)، يسجّل مواضع الأخطاء بمصدر SUPERVISOR، ثمّ يؤكّد انتظام الأسبوع فتُصدَر النقاط المعلّقة
// (§٧) دفعةً واحدة عبر AutoGrant القائم (لا منح يوميّ). ويُقرّ تغيير المسار ويعدّل دورة المراجعة.
//
// الصلاحيّة (§٢، §٦): المشرف يرى حفّاظه المُسندين فقط ويكتب لهم فقط؛ المدير يرى الجميع ويكتب لهم.

type Db = PrismaClient | Prisma.TransactionClient;

const MANAGE_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const;

const dowOf = (iso: string): number => new Date(`${iso}T00:00:00Z`).getUTCDay();
const monthStart = (iso: string): string => `${iso.slice(0, 7)}-01`;

// ── الصلاحيّة ──

function isManager(roles: readonly Role[]): boolean {
  return roles.some((r) => MANAGE_ROLES.includes(r));
}

/** هل يرى المستخدم شاشة المشرف أصلاً؟ مشرفٌ (ARIF) أو مديرٌ. */
export function canViewSupervisor(roles: readonly Role[]): boolean {
  return isManager(roles) || roles.includes(Role.ARIF);
}

/**
 * المدير يكتب للجميع؛ والمشرف (ARIF أو مشرف مُدَّكِر) لحفّاظه المُسندين؛ والنائب في مدّة إنابته لحفّاظ الغائب،
 * فيما يُسمح به للنائب وحده (`deputyMay`): التسميع والأخطاء والحضور وتأكيد الأسبوع.
 */
export async function assertCanActOnHafiz(db: Db, actorUserId: string, studentId: string, { now = new Date(), deputyMay = false }: { now?: Date; deputyMay?: boolean } = {}): Promise<{ deputy: boolean }> {
  const actor = await db.user.findUnique({ where: { id: actorUserId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  const caps = await muddakirCaps(db, { id: actorUserId, roles: actor.roles });
  if (caps.manage) return { deputy: false };
  if (!caps.supervise) throw aerr("screenForSupervisor");
  const link = await db.muddakirSupervision.findFirst({
    where: { supervisorId: actorUserId, studentId, endedAt: null },
    select: { id: true },
  });
  if (link) return { deputy: false };
  if (!(await deputyLinks(db, actorUserId, now, studentId)).length) throw aerr("notSupervisingThisHafiz");
  if (!deputyMay) throw aerr("deputyLimited");
  return { deputy: true };
}

export type MeetingAct = "HEARD" | "ERROR" | "HESITATION" | "UNMARK" | "PRESENT" | "ABSENT" | "EXCUSED" | "NONE" | "CONFIRM" | "REVERSE" | "TRACK" | "CYCLE";
interface Doer { actorId: string; studentId: string; deputy: boolean }
const MEETING_ACT = "MUDDAKIR_MEETING_ACT";

/** يُسجَّل في كلّ عملٍ من قام به، وهل كان نائباً. */
export const logMeeting = (db: Db, who: Doer, act: MeetingAct, detail: { page?: number; line?: number; n?: number } = {}) =>
  emitEvent(db, { type: MEETING_ACT, subjectType: "Student", subjectId: who.studentId, actorId: who.actorId, payload: { act, deputy: who.deputy, ...detail } });

/**
 * معرّفات حفّاظ الفاعل بصلاحيّات مُدَّكِر (تشمل الأدوار المُحصَّرة لا الأدوار العامّة وحدها، و١):
 * المدير/الإداريّ (manage/admin) ⟵ كلّ ملفّات مُدَّكِر؛ المشرف (supervise) ⟵ إسناداته النشطة ومن ينوب عنهم اليوم.
 * `manager` = صلاحيّةُ إدارةٍ كاملة (الإداريّ يرى الكلّ لكنه ليس manager — إجراؤه بطلب).
 */
async function hafizIdsFor(db: Db, actorUserId: string, now: Date): Promise<{ ids: string[]; manager: boolean }> {
  const actor = await db.user.findUnique({ where: { id: actorUserId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  const caps = await muddakirCaps(db, { id: actorUserId, roles: actor.roles });
  if (!caps.view) throw aerr("notAuthorizedViewMuddakir");
  const enrolled = await activeHafizIds(db);
  if (caps.manage || caps.admin) {
    const profiles = await db.muddakirProfile.findMany({ where: { studentId: { in: [...enrolled] } }, select: { studentId: true } });
    return { ids: profiles.map((p) => p.studentId), manager: caps.manage };
  }
  return { ids: (await supervisedIds(db, actorUserId, now)).filter((id) => enrolled.has(id)), manager: false };
}

// ── نافذة اللقاء الأسبوعيّ (§٦): الأسبوع ينتهي بآخر يوم لقاءٍ ≤ اليوم، ويمتدّ ٧ أيّام إلى الوراء ──

/** نافذة الأسبوع بتوقيت مكّة: weekEnd = آخر يوم لقاءٍ ≤ اليوم، وweekStart = قبله بستّة أيّام. */
export function meetingWeek(now: Date, meetingDay: string): { weekStart: string; weekEnd: string } {
  const today = makkahDayDate(now);
  const target = Math.max(0, WEEKDAYS.indexOf(meetingDay as (typeof WEEKDAYS)[number]));
  const back = (dowOf(today) - target + 7) % 7;
  const weekEnd = dayShift(today, -back);
  return { weekStart: dayShift(weekEnd, -6), weekEnd };
}

async function meetingDayOf(db: Db, programId: string): Promise<string> {
  const v = await getProgramSetting(programId, "meetingDay", db as PrismaClient);
  return typeof v === "string" ? v : "WEDNESDAY";
}

/** أوّل أيّام أسبوع اللقاء الذي لم يفت تأكيده. */
export const currentWeekStart = async (db: Db, now: Date): Promise<string> => meetingWeek(now, await meetingDayOf(db, await muddakirProgramId(db))).weekStart;

async function allowedTracks(db: Db, programId: string): Promise<number[]> {
  const v = await getProgramSetting(programId, "tracks", db as PrismaClient);
  return Array.isArray(v) ? (v.filter((x): x is number => typeof x === "number")) : [1, 2, 3];
}

// ═══════════════ القراءات ═══════════════

export interface HafizIndicators {
  studentId: string;
  name: string;
  stage: number;
  track: number;
  shortfallDays: number;        // أيّام التقصير (SHORTFALL)
  makeupPending: number;        // أيّام القضاء المعلّقة الآن (PENDING_MAKEUP)
  excusesThisMonth: number;     // الأعذار هذا الشهر
  excuseLimit: number | null;   // الحدّ الشهريّ (null = بلا حدّ)
  excuseLimitExceeded: boolean; // تنبيهٌ إن تجاوز الحدّ
  repErrors: number;            // مجموع أخطاء التكرار (مؤشّر قوّة)
  weakFaces: number;            // عدد الأوجه الموسومة ضعيفة
  openTreatments: number;       // مواضع العلاج المفتوحة
  trackRequestPending: boolean; // طلب الحافظ تغيير المسار معلّقٌ للإقرار
}

async function indicatorsFor(db: Db, studentId: string, name: string, now: Date, excuseLimit: number | null): Promise<HafizIndicators> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId } });
  const today = makkahDayDate(now);
  const [days, faceAgg, weakFaces, openTreatments, excuseRows, req] = await Promise.all([
    db.muddakirDay.groupBy({ by: ["status"], where: { studentId }, _count: { _all: true } }),
    db.muddakirFace.aggregate({ where: { studentId }, _sum: { repErrors: true } }),
    db.muddakirFace.count({ where: { studentId, weak: true } }),
    db.muddakirError.count({ where: { studentId, resolvedAt: null } }),
    db.muddakirDay.count({ where: { studentId, excuseReason: { not: null }, dayDate: { gte: dateVal(monthStart(today)) } } }),
    latestTrackRequest(db, studentId),
  ]);
  const countOf = (st: MuddakirDayStatus) => days.find((d) => d.status === st)?._count._all ?? 0;
  const trackRequestPending = req != null && req.track !== profile?.track && req.track !== (profile?.pendingTrack ?? undefined);
  return {
    studentId,
    name,
    stage: Number(profile?.currentStageId ?? "1") || 1,
    track: profile?.track ?? 1,
    shortfallDays: countOf(MuddakirDayStatus.SHORTFALL),
    makeupPending: countOf(MuddakirDayStatus.PENDING_MAKEUP),
    excusesThisMonth: excuseRows,
    excuseLimit,
    excuseLimitExceeded: excuseLimit != null && excuseRows > excuseLimit,
    repErrors: faceAgg._sum.repErrors ?? 0,
    weakFaces,
    openTreatments,
    trackRequestPending,
  };
}

async function namesOf(db: Db, studentIds: string[]): Promise<Map<string, string>> {
  if (!studentIds.length) return new Map();
  const rows = await db.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, user: { select: { nameAsInId: true } } } });
  return new Map(rows.map((r) => [r.id, r.user.nameAsInId]));
}

export type MeetingStatus = "PRESENT" | "ABSENT" | "EXCUSED" | "NONE";
export interface DashboardHafiz extends HafizIndicators {
  attendance: MeetingStatus;
  /** يراه بالإنابة: عمّن، وإلى متى. */
  deputy: { name: string; until: string } | null;
}
/** `meetingOn`: يوم اللقاء الذي يُسجَّل حضوره، وهو آخر يوم لقاءٍ مضى أو اليوم. */
export interface SupervisorDashboard { canManageAll: boolean; meetingOn: string; hafiz: DashboardHafiz[] }

async function attendanceOf(db: Db, studentIds: string[], weekStart: string): Promise<(studentId: string) => MeetingStatus> {
  const rows = await db.muddakirMeetingAttendance.findMany({ where: { studentId: { in: studentIds }, weekStart: dateVal(weekStart) }, select: { studentId: true, status: true } });
  const by = new Map(rows.map((x) => [x.studentId, x.status as MeetingStatus]));
  return (id) => by.get(id) ?? "NONE";
}

/** من ينوب هذا الفاعل عنهم اليوم، باسم المشرف الأصليّ. */
async function deputyNames(db: Db, actorUserId: string, now: Date): Promise<Map<string, { name: string; until: string }>> {
  const links = await deputyLinks(db, actorUserId, now);
  if (!links.length) return new Map();
  const people = new Map((await db.user.findMany({ where: { id: { in: links.map((l) => l.absentId) } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]));
  return new Map(links.map((l) => [l.studentId, { name: people.get(l.absentId) ?? "—", until: l.endsOn }]));
}

/** لوحة المشرف (§٦، بند ١): حفّاظه ومؤشّرات كلٍّ. المدير يرى الجميع. */
export async function supervisorDashboard(actorUserId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<SupervisorDashboard> {
  const { ids, manager } = await hafizIdsFor(db, actorUserId, now);
  const programId = await muddakirProgramId(db);
  const limitSetting = await getProgramSetting(programId, "monthlyExcuseLimit", db);
  const excuseLimit = typeof limitSetting === "number" && limitSetting > 0 ? limitSetting : null;
  const names = await namesOf(db, ids);
  const { weekStart, weekEnd } = meetingWeek(now, await meetingDayOf(db, programId));
  const [rows, attendance, deputies] = await Promise.all([
    Promise.all(ids.map((id) => indicatorsFor(db, id, names.get(id) ?? "—", now, excuseLimit))), attendanceOf(db, ids, weekStart), deputyNames(db, actorUserId, now),
  ]);
  const hafiz = rows.map((h) => ({ ...h, attendance: attendance(h.studentId), deputy: manager ? null : deputies.get(h.studentId) ?? null }));
  hafiz.sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return { canManageAll: manager, meetingOn: weekEnd, hafiz };
}

export interface HafizDetail {
  studentId: string;
  name: string;
  track: number;
  pendingTrack: number | null;
  effectiveFrom: string | null;
  reviewCycleDays: number;
  tracks: number[];
  week: { weekStart: string; weekEnd: string; meetingDay: string; confirmed: boolean; heardCount: number };
  facesToHear: { page: number; weak: boolean }[];   // أوجه الربط التي لم تُسمَع بعد (الضعيف أوّلاً)
  heardThisWeek: number[];                            // أوجهٌ سُمِعت في نافذة الأسبوع
  openTreatments: { page: number; lineNo: number; source: string }[];
  trackRequest: { track: number } | null;            // طلبٌ معلّقٌ للإقرار
  stageProgress: StageProgress | null;                // ختام المرحلة (§٧): جاهزيّة السرد والوضع (null إن لم تُبذر بيانات المصحف)
  tathbit: TathbitSupervisorView | null;              // التثبيت (§١٢): الدرجة والمواضع المفاجئة (للمشرف فقط، تعديل ٣)
  indicators: HafizIndicators;
  attendance: MeetingStatus;
  deputy: { name: string; until: string } | null;     // يفتحه نائبٌ: ليس له إلّا التسميع والأخطاء والحضور والتأكيد
  log: MeetingLogRow[];
}

/** عملٌ في لقاء الحافظ ومن قام به، الأحدث أوّلاً. */
export interface MeetingLogRow { act: MeetingAct; page: number | null; line: number | null; n: number | null; by: string; deputy: boolean; at: string }

const LOG_ROWS = 30;
async function meetingLog(db: Db, studentId: string): Promise<MeetingLogRow[]> {
  const rows = await db.event.findMany({ where: { type: MEETING_ACT, subjectType: "Student", subjectId: studentId }, orderBy: { createdAt: "desc" }, take: LOG_ROWS });
  const people = new Map((await db.user.findMany({ where: { id: { in: rows.flatMap((x) => x.actorId ?? []) } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]));
  return rows.map((x) => {
    const p = (x.payload ?? {}) as { act: MeetingAct; deputy?: boolean; page?: number; line?: number; n?: number };
    return { act: p.act, page: p.page ?? null, line: p.line ?? null, n: p.n ?? null, by: people.get(x.actorId ?? "") ?? "—", deputy: !!p.deputy, at: x.createdAt.toISOString() };
  });
}

/** عرض التثبيت للمشرف — يتضمّن المواضع المفاجئة (لا تصل الحافظ أبداً، تعديل ٣). */
export interface TathbitSupervisorView {
  phase: "TATHBIT" | "PERMANENT";
  degreeNo: number;
  dailyJuz: number;
  khatmaInDegree: number;
  cumulativeKhatmat: number;
  finishedLadder: boolean;
  awaitingApproval: boolean; // اجتاز السرد الختاميّ وينتظر اعتماد المشرف (§١٢)
  surprisePositions: { juz: number; fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }[];
}

/** تفصيل حافظٍ للقاء الأسبوعيّ (§٦، بند ٢): أوجه أسبوعه، مواضع العلاج، حالة الأسبوع وطلب المسار. */
export async function supervisorHafizDetail(actorUserId: string, studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<HafizDetail> {
  const { deputy } = await assertCanActOnHafiz(db, actorUserId, studentId, { now, deputyMay: true });
  await applyDueTrackChange(db, studentId, makkahDayDate(now));
  const profile = await db.muddakirProfile.findUnique({ where: { studentId } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  const programId = await muddakirProgramId(db);
  const meetingDay = await meetingDayOf(db, programId);
  const { weekStart, weekEnd } = meetingWeek(now, meetingDay);
  const startB = makkahDayBounds(weekStart).start;
  const endB = makkahDayBounds(weekEnd).end;

  const [name, inRibat, heard, treatments, week, req, tracks, excuseLimitSetting] = await Promise.all([
    namesOf(db, [studentId]).then((m) => m.get(studentId) ?? "—"),
    db.muddakirFace.findMany({ where: { studentId, state: MuddakirFaceState.IN_RIBAT }, select: { page: true, weak: true } }),
    db.muddakirFace.findMany({ where: { studentId, heardAt: { gte: startB, lt: endB } }, select: { page: true } }),
    db.muddakirError.findMany({ where: { studentId, resolvedAt: null }, select: { page: true, lineNo: true, source: true }, orderBy: [{ page: "asc" }, { lineNo: "asc" }] }),
    db.muddakirWeek.findUnique({ where: { studentId_weekStart: { studentId, weekStart: dateVal(weekStart) } } }),
    latestTrackRequest(db, studentId),
    allowedTracks(db, programId),
    getProgramSetting(programId, "monthlyExcuseLimit", db),
  ]);

  const excuseLimit = typeof excuseLimitSetting === "number" && excuseLimitSetting > 0 ? excuseLimitSetting : null;
  const indicators = await indicatorsFor(db, studentId, name, now, excuseLimit);
  let stageProgress: StageProgress | null = null;
  try { stageProgress = await getStageProgress(studentId, db); } catch { /* بيانات المصحف/الأحزاب غير مبذورة */ }
  const tathbit = await tathbitSupervisorView(db, studentId, weekStart, now);
  const pending = req != null && req.track !== profile.track && req.track !== (profile.pendingTrack ?? undefined);

  return {
    studentId,
    name,
    track: profile.track,
    pendingTrack: profile.pendingTrack,
    effectiveFrom: profile.effectiveFrom ? isoOf(profile.effectiveFrom) : null,
    reviewCycleDays: profile.reviewCycleDays,
    tracks,
    week: { weekStart, weekEnd, meetingDay, confirmed: week?.regularityConfirmedAt != null, heardCount: week?.heardCount ?? 0 },
    facesToHear: inRibat.sort((a, b) => Number(b.weak) - Number(a.weak) || a.page - b.page),
    heardThisWeek: heard.map((f) => f.page).sort((a, b) => a - b),
    openTreatments: treatments,
    trackRequest: pending ? { track: req!.track } : null,
    stageProgress,
    tathbit,
    indicators,
    attendance: (await attendanceOf(db, [studentId], weekStart))(studentId),
    deputy: deputy ? (await deputyNames(db, actorUserId, now)).get(studentId) ?? null : null,
    log: await meetingLog(db, studentId),
  };
}

// ── التثبيت: عرض المشرف ومواضعه المفاجئة (لا تصل الحافظ، تعديل ٣) ──

/** تبعثرٌ حتميّ (مزيجُ معرّف الحافظ + الأسبوع) — ثابتٌ للأسبوع فلا تتغيّر المواضع عند كلّ فتح. */
function seededOrder(seed: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  const idx = Array.from({ length: n }, (_, i) => i + 1);
  for (let i = n - 1; i > 0; i--) { h = (Math.imul(h, 48271) + 1) >>> 0; const j = h % (i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx;
}

async function tathbitSupervisorView(db: Db, studentId: string, weekStart: string, now: Date): Promise<TathbitSupervisorView | null> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true } });
  if (!profile || profile.phase === "MEMORIZE") return null;
  const v = await getWardView(studentId, db as PrismaClient, now);
  if (!v.active && !v.finishedLadder) return null;

  // مواضع مفاجئة بقدر weeklySurpriseJuz جزءاً من ورد الأسبوع (عشوائيّةٌ ثابتةٌ للأسبوع، يغيّرها المشرف).
  const programId = await muddakirProgramId(db);
  const surpriseSetting = await getProgramSetting(programId, "weeklySurpriseJuz", db as PrismaClient);
  const count = typeof surpriseSetting === "number" && surpriseSetting > 0 ? surpriseSetting : 1;
  const hizb = (await db.hizbBoundary.findMany()) as unknown as HizbRow[];
  const juz = hizb.length ? juzBoundsFromHizb(hizb) : [];
  const order = seededOrder(`${studentId}:${weekStart}`, 30);
  const picked = order.slice(0, Math.min(count, 30)).sort((a, b) => a - b);
  const surprisePositions = picked
    .map((j) => juz.find((x) => x.juz === j))
    .filter((x): x is NonNullable<typeof x> => x != null)
    .map((x) => ({ juz: x.juz, fromSurah: x.startSurah, fromAyah: x.startAyah, toSurah: x.endSurah, toAyah: x.endAyah }));

  const passedFinal = v.finishedLadder && v.phase === "TATHBIT"
    && (await db.muddakirRecitation.findFirst({ where: { studentId, kind: "TATHBIT_FINAL", passed: true }, select: { id: true } })) != null;

  return {
    phase: v.phase === "PERMANENT" ? "PERMANENT" : "TATHBIT",
    degreeNo: v.degreeNo, dailyJuz: v.dailyJuz, khatmaInDegree: v.khatmaInDegree,
    cumulativeKhatmat: v.cumulativeKhatmat, finishedLadder: v.finishedLadder, awaitingApproval: passedFinal, surprisePositions,
  };
}

/**
 * يعتمد المشرف ختام التثبيت (§١٢): لا تصدر الشهادة إلا بعد اجتياز السرد الختاميّ + اعتماده. تُصدَر
 * شهادة MUDDAKIR_TATHBIT ويُنقل الحافظ إلى الورد الدائم (PERMANENT). idempotent (لا تُكرَّر الشهادة).
 */
export async function approveTathbit(args: { actorUserId: string; studentId: string }, db: PrismaClient = prisma): Promise<{ certificateId: string; alreadyApproved: boolean }> {
  await assertCanActOnHafiz(db, args.actorUserId, args.studentId);
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId }, select: { phase: true } });
  // قبل فحص الطور: الاعتماد نفسه ينقله إلى PERMANENT، فإعادته تُرجع الشهادة القائمة لا خطأً.
  const existing = await db.certificate.findFirst({ where: { studentId: args.studentId, template: "MUDDAKIR_TATHBIT" }, select: { id: true } });
  if (existing) return { certificateId: existing.id, alreadyApproved: true };
  if (!profile || profile.phase !== "TATHBIT") throw verr("hafizNotInTathbit");
  const passed = await db.muddakirRecitation.findFirst({ where: { studentId: args.studentId, kind: "TATHBIT_FINAL", passed: true }, select: { id: true } });
  if (!passed) throw verr("noTathbitFinalToApprove");

  return db.$transaction(async (tx) => {
    const cert = await tx.certificate.create({ data: { studentId: args.studentId, template: "MUDDAKIR_TATHBIT", verifyToken: randomUUID() }, select: { id: true } });
    await tx.muddakirProfile.update({ where: { studentId: args.studentId }, data: { phase: "PERMANENT", tathbitDegree: null } });
    await emitEvent(tx, { type: "MUDDAKIR_TATHBIT_CERTIFIED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorUserId, payload: { certificateId: cert.id } });
    return { certificateId: cert.id, alreadyApproved: false };
  });
}

/** الرفع المبكّر: المشرف/المدير يرفع حافظه المُسنَد إلى الدرجة التالية (§١٢) — مع تسجيلٍ، لا نزول. */
export async function raiseHafizDegree(args: { actorUserId: string; studentId: string }, db: PrismaClient = prisma, now: Date = new Date()): Promise<RaiseResult> {
  await assertCanActOnHafiz(db, args.actorUserId, args.studentId);
  return wardRaiseDegree(args.studentId, args.actorUserId, db, now);
}

// ═══════════════ الكتابات ═══════════════

const meetingDoer = async (db: Db, a: { actorUserId: string; studentId: string }, now: Date, deputyMay: boolean): Promise<Doer> =>
  ({ actorId: a.actorUserId, studentId: a.studentId, ...(await assertCanActOnHafiz(db, a.actorUserId, a.studentId, { now, deputyMay })) });

const MEETING_STATUS: readonly unknown[] = ["PRESENT", "ABSENT", "EXCUSED", "NONE"];

/** حضور لقاء الأسبوع: المشرف لحفّاظه، والنائب لمن ينوب عنهم، والمدير لأيّ حافظ. لا أثر له على النقاط. */
export async function setMeetingAttendance(args: { actorUserId: string; studentId: string; status: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ status: MeetingStatus }> {
  const who = await meetingDoer(db, args, now, true);
  if (!MEETING_STATUS.includes(args.status)) throw verr("noChangeRequested");
  if (!(await activeHafizIds(db)).has(args.studentId)) throw verr("hafizNotEnrolledInMuddakir");
  const status = args.status as MeetingStatus;
  const { weekStart } = meetingWeek(now, await meetingDayOf(db, await muddakirProgramId(db)));
  await db.$transaction(async (tx) => {
    const key = { studentId: args.studentId, weekStart: dateVal(weekStart) };
    const was = await tx.muddakirMeetingAttendance.findUnique({ where: { studentId_weekStart: key }, select: { status: true } });
    if ((was?.status ?? "NONE") === status) return;
    const set = { status, markedBy: args.actorUserId, markedAt: now };
    await tx.muddakirMeetingAttendance.upsert({ where: { studentId_weekStart: key }, create: { ...key, ...set }, update: set });
    await logMeeting(tx, who, status);
  });
  return { status };
}

/** يسمّع المشرف وجهاً (§٤٫٢/§٦): IN_RIBAT → HEARD، ثمّ IN_REVIEW إن تجاوز نافذة الربط. */
export async function markHeard(args: { actorUserId: string; studentId: string; page: number }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ heard: boolean }> {
  const who = await meetingDoer(db, args, now, true);
  const ok = await markFaceHeard(db, args.studentId, args.page, args.actorUserId, now);
  if (ok) {
    await logMeeting(db, who, "HEARD", { page: args.page });
    const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId }, select: { track: true } });
    const settings = await loadDayEngineSettings(db);
    await transitionReviewStates(db, args.studentId, makkahDayDate(now), profile?.track ?? 1, settings);
  }
  return { heard: ok };
}

/** يسجّل المشرف موضع خطأٍ (§٤٫٤/§٦): الصفحة + السطر من MushafLine، مصدره SUPERVISOR. idempotent. */
export async function recordSupervisorError(args: { actorUserId: string; studentId: string; page: number; lineNo: number }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ recorded: boolean }> {
  const who = await meetingDoer(db, args, now, true);
  if (!Number.isInteger(args.page) || !Number.isInteger(args.lineNo)) throw verr("invalidPosition");
  const line = await db.mushafLine.findUnique({ where: { page_lineNo: { page: args.page, lineNo: args.lineNo } }, select: { page: true } });
  if (!line) throw verr("positionNotInMushaf");
  const exists = await db.muddakirError.findFirst({ where: { studentId: args.studentId, page: args.page, lineNo: args.lineNo, resolvedAt: null }, select: { id: true } });
  if (!exists) {
    await db.muddakirError.create({ data: { studentId: args.studentId, page: args.page, lineNo: args.lineNo, source: MuddakirErrorSource.SUPERVISOR, openedOn: dateVal(makkahDayDate(now)), recordedById: args.actorUserId } });
    await logMeeting(db, who, "ERROR", { page: args.page, line: args.lineNo });
  }
  return { recorded: true };
}

/**
 * يُقرّ المشرف تغيير المسار (§٤٫١/§٦): يضبط pendingTrack بالمسار المطلوب (الممرَّر أو آخر طلبٍ من
 * الحافظ) وeffectiveFrom = الغد بتوقيت مكّة، فيُطبَّق من يومه (applyDueTrackChange).
 */
export async function approveTrackChange(args: { actorUserId: string; studentId: string; track?: number }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ pendingTrack: number; effectiveFrom: string }> {
  const who = await meetingDoer(db, args, now, false);
  const programId = await muddakirProgramId(db);
  let track = args.track;
  if (track == null) track = (await latestTrackRequest(db, args.studentId))?.track;
  if (track == null) throw verr("noTrackChangeRequest");
  const tracks = await allowedTracks(db, programId);
  if (!tracks.includes(track)) throw verr("trackNotAllowed");
  const effectiveFrom = dayShift(makkahDayDate(now), 1); // الغد بتوقيت مكّة
  await db.muddakirProfile.update({ where: { studentId: args.studentId }, data: { pendingTrack: track, effectiveFrom: dateVal(effectiveFrom) } });
  await logMeeting(db, who, "TRACK", { n: track });
  return { pendingTrack: track, effectiveFrom };
}

/** يعدّل المشرف دورة المراجعة لحافظه (§٤٫٣/§٦) — عددٌ موجب. */
export async function setReviewCycleDays(args: { actorUserId: string; studentId: string; days: number }, db: PrismaClient = prisma): Promise<{ reviewCycleDays: number }> {
  const who = await meetingDoer(db, args, new Date(), false);
  if (!Number.isInteger(args.days) || args.days < 1) throw verr("reviewCyclePositiveInt");
  await db.muddakirProfile.update({ where: { studentId: args.studentId }, data: { reviewCycleDays: args.days } });
  await logMeeting(db, who, "CYCLE", { n: args.days });
  return { reviewCycleDays: args.days };
}

// ═══════════════ تأكيد انتظام الأسبوع وإصدار النقاط المعلّقة (§٦ بند ٣، §٧) ═══════════════

/** معرّف أسبوع الحافظ (MuddakirWeek) للنافذة الحاليّة — يُنشأ عند اللزوم. */
async function ensureWeek(db: Db, studentId: string, weekStart: string): Promise<string> {
  const w = await db.muddakirWeek.upsert({
    where: { studentId_weekStart: { studentId, weekStart: dateVal(weekStart) } },
    update: {},
    create: { studentId, weekStart: dateVal(weekStart) },
  });
  return w.id;
}

export interface ConfirmWeekResult { weekId: string; heardCount: number }

/**
 * يؤكّد المشرف انتظام الأسبوع (§٦ بند ٣): تُقيَّد نقاط أيّامه المحسومة وما اجتازه من سرد (points-daily) بقيم
 * الإدارة. اليوم الذي لم ينتهِ يُقيَّد حين يُحسم. والتأكيد الثاني لا يكرّر، وما تغيّر سببه يُعكس.
 */
export async function confirmWeekRegularity(args: { actorUserId: string; studentId: string }, db: PrismaClient = prisma, now: Date = new Date()): Promise<ConfirmWeekResult> {
  const who = await meetingDoer(db, args, now, true);
  const { weekStart } = meetingWeek(now, await meetingDayOf(db, await muddakirProgramId(db)));
  const heardAt = { gte: makkahDayBounds(weekStart).start, lt: makkahDayBounds(dayShift(weekStart, 6)).end };
  return db.$transaction(async (tx) => {
    const weekId = await ensureWeek(tx, args.studentId, weekStart);
    const heardCount = await tx.muddakirFace.count({ where: { studentId: args.studentId, heardAt } });
    await tx.muddakirWeek.update({ where: { id: weekId }, data: { regularityConfirmedAt: now, confirmedById: args.actorUserId, heardCount } });
    await logMeeting(tx, who, "CONFIRM", { n: heardCount });
    await settleDaily(tx, args.studentId, now, args.actorUserId);
    await emitEvent(tx, { type: "MUDDAKIR_WEEK_CONFIRMED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorUserId, payload: { weekId, weekStart, heardCount } });
    return { weekId, heardCount };
  }, { timeout: 20_000 });
}

/**
 * يعكس نقاط أسبوعٍ مؤكَّد بقيدٍ معاكس (النمط القائم، §٧): لكلّ منحٍ غير معكوسٍ مرجعُه هذا الأسبوع،
 * يُعلَّم معكوساً (reversedAt) ويُنشَر قيدٌ تعويضيٌّ بالقيمة المعاكسة (لا حذف)، ويُفكّ تأكيد الأسبوع.
 */
export async function reverseWeekGrants(args: { actorUserId: string; studentId: string }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ reversed: number }> {
  const who = await meetingDoer(db, args, now, false);
  const programId = await muddakirProgramId(db);
  const meetingDay = await meetingDayOf(db, programId);
  const { weekStart } = meetingWeek(now, meetingDay);
  const week = await db.muddakirWeek.findUnique({ where: { studentId_weekStart: { studentId: args.studentId, weekStart: dateVal(weekStart) } }, select: { id: true } });
  if (!week) return { reversed: 0 };

  return db.$transaction(async (tx) => {
    const grants = await tx.autoGrant.findMany({ where: { studentId: args.studentId, sourceRef: { startsWith: `${week.id}:` }, reversedAt: null }, select: { id: true, eventType: true, pointTransactionId: true } });
    for (const g of grants) {
      await tx.autoGrant.update({ where: { id: g.id }, data: { reversedAt: now, reversedById: args.actorUserId } });
      const orig = await tx.pointTransaction.findUnique({ where: { id: g.pointTransactionId }, select: { amount: true, pointItemId: true } });
      if (!orig || orig.amount === 0) continue;
      const comp = await tx.pointTransaction.create({
        data: { studentId: args.studentId, pointItemId: orig.pointItemId, amount: -orig.amount, grantSource: PointGrantSource.AUTO, grantedByUserId: args.actorUserId, note: `عكس تأكيد أسبوع مُدَّكِر (${g.eventType})` },
      });
      await emitEvent(tx, { type: "POINTS_REVERSED_AUTO", subjectType: "Student", subjectId: args.studentId, actorId: args.actorUserId, payload: { reversedGrantId: g.id, eventType: g.eventType, amount: -orig.amount, compensationTxnId: comp.id } });
    }
    await tx.muddakirWeek.update({ where: { id: week.id }, data: { regularityConfirmedAt: null, confirmedById: null } });
    await logMeeting(tx, who, "REVERSE");
    return { reversed: grants.length + (await reverseDailyWeek(tx, args.studentId, weekStart, args.actorUserId)) };
  });
}
