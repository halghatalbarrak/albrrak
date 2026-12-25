/**
 * تقرير مسيرة الطالب: قائمةٌ، وملفٌّ يُحمَّل عند فتحه، وشهرٌ هجريٌّ يُتنقَّل فيه. قراءةٌ فقط.
 *
 * ما لا يوجد في القاعدة يُرجَع null، والواجهة تكتبه «غير مسجّل»، ولا يُستنتج من غيره.
 * رقم الهويّة لا يخرج من هنا أبداً؛ كشفه من /reveal-id وحده، بسطرٍ في سجلّ الاطّلاع.
 */
import type { HasadKind } from "@/lib/hasad-rating";
import { studentFollowUps, type FollowUpEntry } from "./follow-ups";
import { AttendanceStatus, ProgramKey, QaidahEvalResult, Role, type HasadResult, type NoteCategory, type RecitationGrade, type PrismaClient } from "@prisma/client";

import { addDays, hijriMonthDays } from "@/lib/hijri-month";
import { makkahDayBounds, makkahDayDate } from "@/lib/makkah-day";
import { pointOfKey } from "@/lib/maraqi-order";
import { prisma } from "@/lib/prisma";
import type { AdminMode } from "@/lib/admin-mode";
import { enrolledIn } from "./admin-modes";
import { classCalendar } from "./class-days";
import { aerr, verr } from "./errors";
import { assertGuardianOwnsStudent } from "./guardian-summary";
import { estimateKhatmDate, type KhatmResult } from "./estimate-khatm";
import { listStudentBadges } from "./gamification/badges";
import { displayBoundary } from "./maraqi";
import { memorizedFrontier } from "./maraqi-consolidation";
import { getQaidahPosition } from "./qaidah-session";
import { approvedLeaves } from "./leave";

export interface JourneyActor { id: string; roles: Role[] }
const isManager = (a: JourneyActor) => a.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER);
const teaches = (teacherId: string) => ({ teachers: { some: { teacherId, endedAt: null } } });
const iso = (d: Date): string => d.toISOString().slice(0, 10);

export interface JourneyListRow { id: string; name: string; circleId: string | null; circleName: string | null }

/** الأسماء وحلقاتها فقط. المعلّم: طلاب حلقاته. الإدارة: كلّ المقيَّدين. وكلّ جانبٍ (الحلقات أو المُدَّكِر) طلابه وحدهم. */
export async function listJourneyStudents(actor: JourneyActor, mode: AdminMode, db: PrismaClient = prisma): Promise<JourneyListRow[]> {
  const rows = await db.enrollment.findMany({
    where: { ...enrolledIn(mode), student: { deletedAt: null }, ...(isManager(actor) ? {} : { circle: teaches(actor.id) }) },
    select: { circle: { select: { id: true, nameAr: true } }, student: { select: { id: true, user: { select: { nameAsInId: true } } } } },
  });
  return rows
    .map((r) => ({ id: r.student.id, name: r.student.user.nameAsInId, circleId: r.circle?.id ?? null, circleName: r.circle?.nameAr ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** ٤٠٣ لمعلّمٍ ليس الطالب في حلقته الآن (ولو كان بديلاً أو معلّماً سابقاً). */
async function assertCanView(actor: JourneyActor, studentId: string, db: PrismaClient): Promise<void> {
  const student = await db.student.findFirst({ where: { id: studentId, deletedAt: null }, select: { id: true } });
  if (isManager(actor)) { if (!student) throw verr("studentNotFound"); return; }
  const link = student && await db.enrollment.findFirst({ where: { studentId, endedAt: null, circle: teaches(actor.id) }, select: { id: true } });
  if (!link) throw aerr("sessionOwnStudentsOnly");
}

export interface JourneyProfile {
  /** أوّل قيدٍ له في المنصّة؛ وقد يكون بعد انضمامه الحقيقيّ. */
  joinedOn: string | null;
  circleName: string | null;
  teachers: string[];
  program: ProgramKey | null;
  trackName: string | null;
  position: { surah: number; ayah: number } | null;
  /** درس القاعدة المدنيّة الحاليّ. */
  lesson: string | null;
  points: number;
  notes: { id: string; on: string; category: NoteCategory; body: string; author: string }[];
  badges: { id: string; nameAr: string; emoji: string | null; kind?: string; on: string }[];
  hasad: { id: string; on: string; label: string; result: HasadResult | null; /** نوعه ومحاولته: لما بعد الحكم ١٠. */ kind: HasadKind | null; attemptNo: number; decision: string | null; errors: number | null }[];
  khatm: KhatmResult;
  followUps: FollowUpEntry[];
}

const LATEST = 30;

/** بداية بقائه في حلقته الحاليّة: لا يُطالَب برصدِ يومٍ قبلها. تغيير البرنامج داخلها لا يقطعها. */
async function inCircleSince(studentId: string, db: PrismaClient): Promise<string | null> {
  const all = await db.enrollment.findMany({ where: { studentId }, orderBy: { startedAt: "desc" }, select: { circleId: true, startedAt: true, endedAt: true } });
  const current = all.find((e) => !e.endedAt);
  if (!current?.circleId) return null;
  let start = current.startedAt;
  for (const e of all) {
    if (e.startedAt > current.startedAt) continue;
    if (e.circleId !== current.circleId) break;
    if (e !== current && makkahDayDate(e.endedAt!) < makkahDayDate(start)) break; // انقطاع
    start = e.startedAt;
  }
  return makkahDayDate(start);
}

export async function getJourneyProfile(actor: JourneyActor, studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyProfile> {
  await assertCanView(actor, studentId, db);
  const [firstEnrollment, enrollment, track, points, notes, badges, hasads, exams, khatm, followUps] = await Promise.all([
    db.enrollment.findFirst({ where: { studentId }, orderBy: { startedAt: "asc" }, select: { startedAt: true } }),
    db.enrollment.findFirst({
      where: { studentId, endedAt: null },
      select: {
        program: { select: { key: true } },
        circle: { select: { nameAr: true, teachers: { where: { endedAt: null }, select: { teacher: { select: { nameAsInId: true } } } } } },
      },
    }),
    db.trackAssignment.findFirst({ where: { studentId, endedAt: null }, orderBy: { startedAt: "desc" }, select: { track: { select: { nameAr: true } } } }),
    db.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } }),
    db.studentNote.findMany({
      where: { studentId }, orderBy: { createdAt: "desc" }, take: LATEST,
      select: { id: true, createdAt: true, category: true, body: true, author: { select: { nameAsInId: true } } },
    }),
    listStudentBadges(studentId, db),
    db.hasad.findMany({ where: { studentId, conductedAt: { not: null } }, orderBy: { conductedAt: "desc" }, take: LATEST, include: { _count: { select: { pageErrors: true } } } }),
    db.stageExam.findMany({ where: { studentId }, orderBy: { startedOn: "desc" }, take: LATEST }),
    estimateKhatmDate(studentId, now, db),
    studentFollowUps(studentId, LATEST, db),
  ]);
  const program = enrollment?.program?.key ?? null;
  const [stages, frontier, qaidah] = await Promise.all([
    db.stage.findMany({ where: { id: { in: [...hasads.map((h) => h.stageId), ...exams.map((e) => e.mainStageId)] } }, select: { id: true, nameAr: true } }),
    program === ProgramKey.MARAQI ? memorizedFrontier(studentId, db) : null,
    program === ProgramKey.QAIDAH_MADANIYYAH ? getQaidahPosition(studentId, db) : null,
  ]);
  const label = new Map(stages.map((s) => [s.id, displayBoundary(s.nameAr)]));
  return {
    joinedOn: firstEnrollment && makkahDayDate(firstEnrollment.startedAt),
    circleName: enrollment?.circle?.nameAr ?? null,
    teachers: enrollment?.circle?.teachers.map((t) => t.teacher.nameAsInId) ?? [],
    program,
    trackName: track?.track.nameAr ?? null,
    position: frontier === null ? null : pointOfKey(frontier),
    lesson: qaidah?.current?.lessonName ?? null,
    points: points._sum.amount ?? 0,
    notes: notes.map((n) => ({ id: n.id, on: makkahDayDate(n.createdAt), category: n.category, body: n.body, author: n.author.nameAsInId })),
    badges: badges.map((b) => ({ id: b.badgeDefId, nameAr: b.nameAr, emoji: b.emoji, kind: b.kind, on: makkahDayDate(b.earnedAt) })),
    hasad: [
      ...hasads.map((h) => ({ id: h.id, on: makkahDayDate(h.conductedAt!), label: label.get(h.stageId) ?? "—", result: h.result, kind: h.kind, attemptNo: h.attemptNo, decision: h.decision, errors: h._count.pageErrors })),
      // حصاد المرحلة مسجَّلٌ فوق، واختبارُها أثره: لا يُعرض مرّتين.
      ...exams.filter((e) => !hasads.some((h) => h.kind === "STAGE" && h.stageId === e.mainStageId && makkahDayDate(h.conductedAt!) === iso(e.startedOn))).map((e) => ({ id: e.id, on: iso(e.startedOn), label: label.get(e.mainStageId) ?? "—", result: e.finalRank, kind: null, attemptNo: 0, decision: null, errors: null })),
    ].sort((a, b) => b.on.localeCompare(a.on)),
    khatm,
    followUps,
  };
}

export interface JourneyDay {
  date: string;
  attendance: AttendanceStatus | null;
  lateMinutes: number | null;
  note: string | null;
  deferred: boolean;
  lesson: null | { mastered: boolean | null; range: [number, number, number, number] | null; attempts: number | null; name: string | null };
  tarseekh: boolean | null;
  tarseekhGrade: RecitationGrade | null;
  murajaah: null | { done: boolean; count: number | null };
  murajaahGrade: RecitationGrade | null;
  /** أخطاء رُصدت في مقاطع الترسيخ والمراجعة ذلك اليوم. */
  errors: number;
}
export interface JourneySummary {
  present: number; late: number; absent: number; excused: number; left: number; unrecorded: number;
  mastered: number; notMastered: number; tarseekh: number; murajaah: number;
  /** صافي نقاط الشهر (المعكوس يُطرح). */
  points: number;
}
export interface JourneyMonth {
  /** أوّل يومٍ في الشهر الهجريّ. */
  first: string;
  prev: string;
  /** null = الشهر الحاليّ، فلا تالٍ له. */
  next: string | null;
  days: JourneyDay[];
  summary: JourneySummary;
}

const GROUP: Record<AttendanceStatus, keyof JourneySummary> = {
  PRESENT: "present", LATE: "late", LEFT_EARLY: "present", ABSENT_UNEXCUSED: "absent",
  ABSENT_EXCUSED: "excused", PRE_EXCUSED: "excused", LEFT_NO_PERMISSION: "left",
};

/** سجلّ الشهر للمعلّم والإدارة، كاملاً. */
export async function getJourneyMonth(actor: JourneyActor, studentId: string, day: string | null, db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyMonth> {
  await assertCanView(actor, studentId, db);
  return monthOf(studentId, day, db, now);
}

/** ما يراه الطالب ووليّه: السجلّ نفسه بلا ملاحظة الراصد ولا الدرجات ولا عدد الأخطاء. */
const forFamily = (m: JourneyMonth): JourneyMonth => ({ ...m, days: m.days.map((d) => ({ ...d, note: null, tarseekhGrade: null, murajaahGrade: null, errors: 0 })) });

/** سجلّ الطالب عن نفسه. null لمن لا سجلّ طالبٍ له. */
export async function getMyMonth(userId: string, day: string | null, db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyMonth | null> {
  const student = await db.student.findFirst({ where: { userId, deletedAt: null }, select: { id: true } });
  return student && forFamily(await monthOf(student.id, day, db, now));
}

/** سجلّ الابن لوليّه المرتبط به وحده. */
export async function getChildMonth(guardianId: string, studentId: string, day: string | null, db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyMonth> {
  await assertGuardianOwnsStudent(guardianId, studentId, db);
  return forFamily(await monthOf(studentId, day, db, now));
}

/** الشهر الهجريّ الذي يقع فيه `day`: أيّام الحلقة المنقضية منذ قيده، وما سواها إن كان فيه رصد. */
async function monthOf(studentId: string, day: string | null, db: PrismaClient, now: Date): Promise<JourneyMonth> {
  const today = makkahDayDate(now);
  const asked = day ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asked) || Number.isNaN(Date.parse(asked)) || asked > "2100" || asked < "2000") throw verr("dateRequired");
  const month = hijriMonthDays(asked > today ? today : asked);
  const first = month[0], last = month[month.length - 1];
  const date = { gte: new Date(`${first}T00:00:00Z`), lte: new Date(`${last}T00:00:00Z`) };
  const mine = { studentId, date };

  const [joined, calendar, attendance, sessions, evals, deferred, ownSessions, points] = await Promise.all([
    inCircleSince(studentId, db),
    classCalendar(db, now),
    db.attendance.findMany({ where: mine, select: { date: true, status: true, note: true, lateMinutes: true } }),
    db.dailySession.findMany({ where: mine }),
    db.qaidahDailyEval.findMany({ where: mine, select: { date: true, result: true, lessonId: true } }),
    db.deferredSession.findMany({ where: mine, select: { date: true } }),
    db.dailySession.findMany({ where: { studentId, hifzFromSurah: { not: null } }, select: { id: true } }),
    db.pointTransaction.findMany({ where: { studentId, createdAt: { gte: makkahDayBounds(first).start, lt: makkahDayBounds(last).end } }, select: { amount: true } }),
  ]);
  const leaveFor = await approvedLeaves([studentId], db);
  const [errors, lessons] = await Promise.all([
    db.reviewError.groupBy({ by: ["date"], where: { date, sessionId: { in: ownSessions.map((s) => s.id) } }, _count: { _all: true } }),
    db.stage.findMany({ where: { id: { in: evals.map((e) => e.lessonId) } }, select: { id: true, nameAr: true } }),
  ]);
  const by = <T extends { date: Date }>(rows: T[]) => new Map(rows.map((r) => [iso(r.date), r]));
  const att = by(attendance), sess = by(sessions), ev = by(evals), err = by(errors), later = by(deferred);

  const days = month.filter((d) => calendar.isClassDay(d)).flatMap((d): JourneyDay[] => {
    const a = att.get(d), s = sess.get(d), e = ev.get(d);
    const recorded = !!(a || s || e || later.has(d) || err.has(d));
    if (!recorded && (d > today || !joined || d < joined)) return [];
    const hifz = s?.hifzFromSurah != null && s.hifzToSurah != null;
    return [{
      date: d,
      attendance: a?.status ?? (d <= today && leaveFor(studentId, d) ? AttendanceStatus.PRE_EXCUSED : null),
      lateMinutes: a?.lateMinutes ?? null,
      note: a?.note ?? null,
      deferred: later.has(d) || e?.result === QaidahEvalResult.DEFERRED,
      lesson: hifz
        ? { mastered: s!.hifzMastered, range: [s!.hifzFromSurah!, s!.hifzFromAyah ?? 1, s!.hifzToSurah!, s!.hifzToAyah ?? 1], attempts: s!.hifzAttempts, name: null }
        : e && e.result !== QaidahEvalResult.DEFERRED
          ? { mastered: e.result === QaidahEvalResult.MASTERED, range: null, attempts: null, name: lessons.find((l) => l.id === e.lessonId)?.nameAr ?? null }
          : null,
      tarseekh: s?.tarseekhDone ?? null,
      tarseekhGrade: s?.tarseekhGrade ?? null,
      murajaah: s?.murajaahDone == null ? null : { done: s.murajaahDone, count: s.murajaahCount },
      murajaahGrade: s?.murajaahGrade ?? null,
      errors: err.get(d)?._count._all ?? 0,
    }];
  });

  const summary: JourneySummary = { present: 0, late: 0, absent: 0, excused: 0, left: 0, unrecorded: 0, mastered: 0, notMastered: 0, tarseekh: 0, murajaah: 0, points: 0 };
  for (const d of days) {
    if (d.attendance) summary[GROUP[d.attendance]]++;
    else summary.unrecorded++;
    if (d.lesson?.mastered === true) summary.mastered++;
    if (d.lesson?.mastered === false) summary.notMastered++;
    if (d.tarseekh) summary.tarseekh++;
    if (d.murajaah?.done) summary.murajaah++;
  }
  for (const p of points) summary.points += p.amount;

  const next = addDays(last, 1);
  return { first, prev: addDays(first, -1), next: next > today ? null : next, days: days.reverse(), summary };
}
