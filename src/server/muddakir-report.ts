import { MuddakirFaceState, MuddakirPhase, type MuddakirDeliveryMode, type MuddakirErrorSource, type MuddakirMode, type MuddakirRecitationKind, type PrismaClient } from "@prisma/client";

import { DELETED_PERSON } from "@/lib/deleted-person";
import { prisma } from "@/lib/prisma";
import { makkahDayDate, toRanges, type FaceRange } from "@/lib/muddakir";
import { verr } from "./errors";
import { isoOf } from "./muddakir-day";
import { enrollmentSpans, hafizDays, isDone, isMissed, type HafizDay } from "./muddakir-history";
import { getHafizPosition } from "./muddakir-position";
import { getWardView } from "./muddakir-ward";

// ═══════════════ تقرير الحافظ: من يوم التحاقه إلى اليوم ═══════════════
// قراءةٌ فقط. ما لا تاريخ له في القاعدة لا يُخترع له تاريخ: محفوظُه قبل التحاقه «محفوظ سابق»،
// والشهادة المعتمدة سابقاً بلا تاريخ. الصلاحيّة على المسار.

export interface HafizReport {
  studentId: string; name: string;
  /** أوّل التحاقه بالبرنامج، واليوم. */
  enrolledOn: string | null; today: string;
  stage: number; track: number; phase: MuddakirPhase; fromNas: boolean; mode: MuddakirMode; deliveryMode: MuddakirDeliveryMode;
  days: Pick<HafizDay, "date" | "status">[];
  /** من الأيّام المحكوم فيها: ما أُتمّ (ومنه المقضيّ) من كلّها. */
  regularity: { done: number; total: number };
  pages: {
    prior: { count: number; ranges: FaceRange[] };
    learned: { count: number; byDay: { on: string; ranges: FaceRange[] }[] };
    ribat: number; heard: number; review: number; weak: number; repErrors: number;
    /** أوّل وجهٍ سيأتيه؛ null ⟵ أتمّ المصحف. */
    next: number | null;
  };
  ward: { degree: number; dailyJuz: number; khatmat: number; raises: { on: string; from: number; to: number }[] } | null;
  errors: { open: { page: number; line: number; source: MuddakirErrorSource; on: string }[]; resolved: number };
  recitations: { id: string; on: string | null; kind: MuddakirRecitationKind; stage: number; passed: boolean; examiner: string | null }[];
  weeks: { from: string; heard: number; confirmed: boolean; attendance: "PRESENT" | "ABSENT" | "EXCUSED" | null }[];
  supervisors: { name: string; from: string; to: string | null }[];
}

export async function getHafizReport(studentId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<HafizReport> {
  const [student, profile] = await Promise.all([
    db.student.findFirst({ where: { id: studentId, deletedAt: null }, select: { user: { select: { nameAsInId: true } } } }),
    db.muddakirProfile.findUnique({ where: { studentId } }),
  ]);
  if (!student || !profile) throw verr("hafizNotEnrolledInMuddakir");
  const [spans, days, position, faces, errors, recitations, weeks, supervisions, raises, ward, meetings] = await Promise.all([
    enrollmentSpans(db, studentId),
    hafizDays(studentId, null, db, now),
    getHafizPosition(studentId, db),
    db.muddakirFace.findMany({ where: { studentId, state: { not: MuddakirFaceState.NEW } }, orderBy: { page: "asc" }, select: { page: true, state: true, weak: true, repErrors: true, firstMemorizedOn: true } }),
    db.muddakirError.findMany({ where: { studentId }, orderBy: [{ page: "asc" }, { lineNo: "asc" }], select: { page: true, lineNo: true, source: true, openedOn: true, resolvedAt: true } }),
    db.muddakirRecitation.findMany({ where: { studentId }, orderBy: [{ recitedOn: "desc" }, { createdAt: "desc" }], select: { id: true, recitedOn: true, kind: true, stage: true, passed: true, isLegacy: true, examinerId: true } }),
    db.muddakirWeek.findMany({ where: { studentId }, orderBy: { weekStart: "desc" }, select: { weekStart: true, heardCount: true, regularityConfirmedAt: true } }),
    db.muddakirSupervision.findMany({ where: { studentId }, orderBy: { startedAt: "desc" }, select: { supervisorId: true, startedAt: true, endedAt: true } }),
    db.muddakirDegreeRaise.findMany({ where: { studentId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, fromDegree: true, toDegree: true } }),
    profile.phase === MuddakirPhase.MEMORIZE ? null : getWardView(studentId, db, now),
    db.muddakirMeetingAttendance.findMany({ where: { studentId, status: { not: "NONE" } }, select: { weekStart: true, status: true } }),
  ]);
  const people = await db.user.findMany({ where: { id: { in: [...supervisions.map((x) => x.supervisorId), ...recitations.map((r) => r.examinerId)] } }, select: { id: true, nameAsInId: true } });
  const nameOf = new Map(people.map((p) => [p.id, p.nameAsInId]));

  const enrolledOn = spans[0]?.from ?? null;
  const prior: number[] = [], learned = new Map<string, number[]>();
  for (const f of faces) {
    const on = f.firstMemorizedOn && isoOf(f.firstMemorizedOn);
    if (!on || (enrolledOn && on < enrolledOn)) prior.push(f.page);
    else learned.set(on, [...(learned.get(on) ?? []), f.page]);
  }
  const inState = (s: MuddakirFaceState) => faces.filter((f) => f.state === s).length;
  const done = days.filter((d) => isDone(d.status)).length;

  return {
    studentId, name: student.user.nameAsInId, enrolledOn, today: makkahDayDate(now),
    stage: Number(profile.currentStageId ?? "1") || 1, track: profile.track, phase: profile.phase, fromNas: profile.fromNas, mode: profile.mode, deliveryMode: profile.deliveryMode,
    days: days.map(({ date, status }) => ({ date, status })),
    regularity: { done, total: done + days.filter((d) => isMissed(d.status)).length },
    pages: {
      prior: { count: prior.length, ranges: toRanges(prior) },
      learned: { count: faces.length - prior.length, byDay: [...learned].sort(([a], [b]) => b.localeCompare(a)).map(([on, p]) => ({ on, ranges: toRanges(p) })) },
      ribat: inState(MuddakirFaceState.IN_RIBAT), heard: inState(MuddakirFaceState.HEARD), review: inState(MuddakirFaceState.IN_REVIEW),
      weak: faces.filter((f) => f.weak).length, repErrors: faces.reduce((a, f) => a + f.repErrors, 0),
      next: position.page > 604 ? null : position.page,
    },
    ward: ward && ward.active ? { degree: ward.degreeNo, dailyJuz: ward.dailyJuz, khatmat: ward.cumulativeKhatmat, raises: raises.map((r) => ({ on: makkahDayDate(r.createdAt), from: r.fromDegree, to: r.toDegree })) } : null,
    errors: { open: errors.filter((e) => !e.resolvedAt).map((e) => ({ page: e.page, line: e.lineNo, source: e.source, on: isoOf(e.openedOn) })), resolved: errors.filter((e) => e.resolvedAt).length },
    recitations: recitations.map((r) => ({ id: r.id, on: r.isLegacy ? null : isoOf(r.recitedOn), kind: r.kind, stage: r.stage, passed: r.passed, examiner: r.isLegacy ? null : nameOf.get(r.examinerId) ?? DELETED_PERSON })),
    weeks: [...new Set([...weeks, ...meetings].map((w) => isoOf(w.weekStart)))].sort().reverse().map((from) => {
      const w = weeks.find((x) => isoOf(x.weekStart) === from), met = meetings.find((x) => isoOf(x.weekStart) === from);
      return { from, heard: w?.heardCount ?? 0, confirmed: !!w?.regularityConfirmedAt, attendance: (met?.status ?? null) as "PRESENT" | "ABSENT" | "EXCUSED" | null };
    }),
    supervisors: supervisions.map((x) => ({ name: nameOf.get(x.supervisorId) ?? DELETED_PERSON, from: makkahDayDate(x.startedAt), to: x.endedAt && makkahDayDate(x.endedAt) })),
  };
}
