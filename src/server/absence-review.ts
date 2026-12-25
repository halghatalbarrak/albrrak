import type { AdminMode } from "@/lib/admin-mode";
import { studentIn } from "./admin-modes";
import { AttendanceStatus, AutoEventType, QaidahEvalResult, Role, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { ABSENT_DEFAULT_FROM, EV_ABSENCE_CONFIRMED, EV_ATTENDANCE_CORRECTED, assertCanRecordCircle, attendanceRecordId, toDateOnly } from "./attendance";
import { getAttendanceDayLock } from "./attendance-lock";
import { actorHasCapability } from "./authz";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { classCalendar } from "./class-days";

// ═══════════════ مراجعة سجلّات «غائب» المشكوك فيها ═══════════════
//
// حتى إصلاح #365 كانت شاشة «الحضور والغياب» تُسقط الحاضرين فيُحفظون غائبين. هذا الكشف يجمع
// «غائب» في كلّ حلقةٍ ويومٍ حُفظا منها في تلك المدّة، ليحسمها المعلّم. لا يصحّح شيئاً بنفسه:
// التصحيح عبر markStudentAttendance (وقفل اليوم وعكس النقاط كما هما)، والتأكيد حدثٌ لا يمسّ السجلّ.

/** اكتمال نشر الإصلاح: ما حُفظ بعده صحيح. */
export const REVIEW_SAVED_BEFORE = new Date("2026-12-24T18:45:00Z");

export type ReviewState = "PENDING" | "CORRECTED" | "CONFIRMED";
export type Recited = "lesson" | "tarseekh" | "murajaah";

export interface ReviewRow {
  studentId: string;
  name: string;
  status: AttendanceStatus;
  state: ReviewState;
  /** ما سُجّل للطالب في يومه من تسميع — فارغةٌ إن لم يُسجَّل شيء. */
  recited: Recited[];
  /** نقاط الغياب المخصومة القائمة الآن (موجبة)، صفرٌ إن لم تُخصم أو أُعيدت. */
  deducted: number;
  /** ما أُعيد منها بالتصحيح. */
  returned: number;
}
export interface ReviewDay { date: string; locked: boolean; requested: boolean; rows: ReviewRow[] }
export interface ReviewCircle { circleId: string; name: string; teacherName: string | null; days: ReviewDay[] }
export interface AbsenceReview { pending: number; canUnlock: boolean; circles: ReviewCircle[] }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const MANAGERS: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

/** (حلقة، يوم) حُفظا من شاشة الحضور في مدّة الخلل. */
async function savedDays(db: PrismaClient, circleIds?: string[]): Promise<Map<string, Set<string>>> {
  const events = await db.event.findMany({
    where: { type: "ATTENDANCE_RECORDED", createdAt: { gte: ABSENT_DEFAULT_FROM, lt: REVIEW_SAVED_BEFORE }, ...(circleIds ? { subjectId: { in: circleIds } } : {}) },
    select: { subjectId: true, payload: true },
  });
  const out = new Map<string, Set<string>>();
  for (const e of events) {
    const date = (e.payload as { date?: string } | null)?.date;
    if (!date || date < iso(ABSENT_DEFAULT_FROM)) continue;
    out.set(e.subjectId, (out.get(e.subjectId) ?? new Set()).add(date));
  }
  return out;
}

/** الكشف مرتّباً حسب الحلقة ثمّ اليوم: المعلّم حلقاته وحدها، والإدارة كلّها. */
export async function getAbsenceReview(actorId: string, mode: AdminMode, db: PrismaClient = prisma, now: Date = new Date()): Promise<AbsenceReview> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("attendanceUserNotFound");
  const mine = actor.roles.some((r) => MANAGERS.includes(r))
    ? undefined
    : (await db.circleTeacher.findMany({ where: { teacherId: actorId, endedAt: null }, select: { circleId: true } })).map((c) => c.circleId);
  const saved = mine?.length === 0 ? new Map<string, Set<string>>() : await savedDays(db, mine);
  const canUnlock = await actorHasCapability(actorId, "ATTENDANCE_UNLOCK", db);
  if (saved.size === 0) return { pending: 0, canUnlock, circles: [] };

  const pairs = [...saved].flatMap(([circleId, days]) => [...days].map((date) => ({ circleId, date: new Date(`${date}T00:00:00Z`) })));
  const calendar = await classCalendar(db, now);
  const all = (await db.attendance.findMany({
    where: { OR: pairs, student: studentIn(mode) },
    select: { studentId: true, circleId: true, date: true, status: true, student: { select: { user: { select: { nameAsInId: true } } } } },
  })).filter((a) => calendar.isClassDay(a.date));
  const decisions = await db.event.findMany({
    where: { type: { in: [EV_ATTENDANCE_CORRECTED, EV_ABSENCE_CONFIRMED] }, subjectId: { in: all.map((a) => attendanceRecordId(a.studentId, iso(a.date))) } },
    orderBy: { createdAt: "asc" },
    select: { type: true, subjectId: true },
  });
  const last = new Map(decisions.map((e) => [e.subjectId, e.type])); // الأحدث يغلب
  const stateOf = (a: (typeof all)[number]): ReviewState | null => {
    const decision = last.get(attendanceRecordId(a.studentId, iso(a.date)));
    if (a.status === AttendanceStatus.ABSENT_UNEXCUSED) return decision === EV_ABSENCE_CONFIRMED ? "CONFIRMED" : "PENDING";
    return decision === EV_ATTENDANCE_CORRECTED ? "CORRECTED" : null;
  };
  const records = all.flatMap((a) => { const state = stateOf(a); return state ? [{ ...a, day: iso(a.date), state }] : []; });
  const key = (studentId: string, day: string) => `${studentId}|${day}`;
  const studentIds = [...new Set(records.map((r) => r.studentId))];
  const days = [...new Set(records.map((r) => r.day))];
  const dates = days.map((d) => new Date(`${d}T00:00:00Z`));

  const [sessions, evals, grants, circles, requests] = await Promise.all([
    db.dailySession.findMany({ where: { studentId: { in: studentIds }, date: { in: dates } }, select: { studentId: true, date: true, hifzMastered: true, tarseekhDone: true, murajaahDone: true } }),
    db.qaidahDailyEval.findMany({ where: { studentId: { in: studentIds }, date: { in: dates }, result: { not: QaidahEvalResult.DEFERRED } }, select: { studentId: true, date: true } }),
    db.autoGrant.findMany({ where: { studentId: { in: studentIds }, sourceRef: { in: days }, eventType: AutoEventType.ATTENDANCE_ABSENT }, orderBy: { createdAt: "asc" }, select: { studentId: true, sourceRef: true, reversedAt: true, pointTransactionId: true } }),
    db.circle.findMany({ where: { id: { in: [...saved.keys()] } }, select: { id: true, nameAr: true, teachers: { where: { endedAt: null }, take: 1, select: { teacher: { select: { nameAsInId: true } } } } } }),
    db.approval.findMany({ where: { kind: "ATTENDANCE_UNLOCK", status: "PENDING" }, select: { subjectId: true } }),
  ]);
  const amounts = new Map((await db.pointTransaction.findMany({ where: { id: { in: grants.map((g) => g.pointTransactionId) } }, select: { id: true, amount: true } })).map((t) => [t.id, t.amount]));

  const recited = new Map<string, Set<Recited>>();
  const add = (k: string, what: Recited) => recited.set(k, (recited.get(k) ?? new Set()).add(what));
  for (const s of sessions) {
    const k = key(s.studentId, iso(s.date));
    if (s.hifzMastered !== null) add(k, "lesson");
    if (s.tarseekhDone) add(k, "tarseekh");
    if (s.murajaahDone) add(k, "murajaah");
  }
  for (const e of evals) add(key(e.studentId, iso(e.date)), "lesson");

  const deducted = new Map<string, number>(), returned = new Map<string, number>();
  for (const g of grants) {
    const points = Math.max(0, -(amounts.get(g.pointTransactionId) ?? 0));
    (g.reversedAt ? returned : deducted).set(key(g.studentId, g.sourceRef), points);
  }
  const requested = new Set(requests.map((r) => r.subjectId));

  const out: ReviewCircle[] = [];
  for (const c of circles.sort((a, b) => a.nameAr.localeCompare(b.nameAr, "ar"))) {
    const own = records.filter((r) => r.circleId === c.id);
    if (own.length === 0) continue;
    out.push({
      circleId: c.id, name: c.nameAr, teacherName: c.teachers[0]?.teacher.nameAsInId ?? null,
      days: await Promise.all([...new Set(own.map((r) => r.day))].sort().reverse().map(async (date) => ({
        date,
        locked: (await getAttendanceDayLock(c.id, date, db, now)).locked,
        requested: requested.has(`${c.id}:${date}`),
        rows: own.filter((r) => r.day === date).map((r): ReviewRow => {
          const k = key(r.studentId, date);
          return {
            studentId: r.studentId, name: r.student.user.nameAsInId, status: r.status, state: r.state,
            recited: [...(recited.get(k) ?? [])],
            deducted: deducted.get(k) ?? 0,
            returned: r.state === "CORRECTED" && !deducted.has(k) ? returned.get(k) ?? 0 : 0,
          };
        }).sort((a, b) => a.name.localeCompare(b.name, "ar")),
      }))),
    });
  }
  return { pending: records.filter((r) => r.state === "PENDING").length, canUnlock, circles: out };
}

/** «غائب فعلاً»: يُخرج السجلّ من قائمة المنتظر بحدثٍ، بلا كتابةٍ في الحضور ولا النقاط. */
export async function confirmAbsence(args: { actorId: string; circleId: string; studentId: string; date: string }, db: PrismaClient = prisma): Promise<void> {
  await assertCanRecordCircle(args.actorId, args.circleId, db);
  const date = toDateOnly(args.date);
  const record = await db.attendance.findUnique({ where: { studentId_date: { studentId: args.studentId, date } }, select: { circleId: true, status: true } });
  if (!record || record.circleId !== args.circleId || record.status !== AttendanceStatus.ABSENT_UNEXCUSED) throw verr("absenceNotFound");
  await emitEvent(db, { type: EV_ABSENCE_CONFIRMED, subjectType: "AttendanceRecord", subjectId: attendanceRecordId(args.studentId, iso(date)), actorId: args.actorId, payload: { circleId: args.circleId, date: iso(date) } });
}
