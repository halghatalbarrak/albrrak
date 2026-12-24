/**
 * رئيسيّة الإدارة: كلّ أقسام الصفحة في ردٍّ واحد. قراءةٌ فقط، للمشرف العام ومدير الحلقات والأدمن.
 * لا نصوص هنا: يرجع أرقاماً ورموزاً، والواجهة تترجمها.
 */
import {
  ConsentDecision,
  Gender,
  MarketItemApproval,
  MarketItemType,
  MuddakirDayStatus,
  NoteStatus,
  PurchaseRequestStatus,
  QaidahEvalResult,
  StageExamStatus,
  StudentState,
  type NoteCategory,
  type PrismaClient,
  type TimeSlot,
} from "@prisma/client";

import { hijriMonthDays, addDays } from "@/lib/hijri-month";
import { makkahDayBounds, makkahDayDate, makkahDayStart, dayDiff } from "@/lib/makkah-day";
import { maraqiKey } from "@/lib/maraqi-order";
import { prisma } from "@/lib/prisma";
import { TRIP_REFUND_ITEM_ID, withoutRefunded } from "./trip-refund";
import { phoneForWhatsapp } from "./login-links";
import { getDisabledCircles } from "./circle-disable";
import { computeAge } from "./age-policy";
import { PRESENT_STATUSES, buildFollowUp, getActiveStudentsInCircles, type FollowUpCode } from "./dashboard";
import { estimateKhatmDate, type KhatmResult } from "./estimate-khatm";
import { listPendingFor, type PendingViewer } from "./pending";
import { getUploadDeadlineSettings, getUploadTable, type UploadDeadlineSettings, type UploadRow } from "./upload-log";
import type { UploadStatus } from "@/lib/upload-status";
import { classCalendar } from "./class-days";
import { getCirclesComparison, type CirclesComparison } from "./circles-comparison";

const LINES_PER_FACE = 15;
const FACES_TOTAL = 604;
const FACES_PER_JUZ = 20;
const LIST_MAX = 6;

const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 100) : null);
const isoOf = (d: Date): string => d.toISOString().slice(0, 10);

export interface HomeCircle {
  id: string; name: string; teacherName: string; timeSlot: TimeSlot; programKey: string | null;
  total: number; present: number; mastered: number;
  /** نسبة من أتمّ الترسيخ ممّن رُصد له ترسيخٌ اليوم. */
  tarseekhPct: number | null;
  reviewFaces: number; points: number;
  upload: UploadStatus; uploadedAt: string | null; overdue: boolean;
}

export type HomeFollowCode = FollowUpCode | "AWAITING_READING" | "AWAITING_ACCEPTANCE";
export interface HomeFollowUp {
  studentId: string; name: string; circleName: string | null; code: HomeFollowCode;
  /** لا وليّ مرتبطاً، أو لا رقم صالحاً لأيّ وليّ ⟵ null. */
  guardianPhone: string | null; hasGuardian: boolean; gender: Gender;
  /** أيّام الحلقات للسبب: غيابه المتتالي، أو أيّامه بلا حفظٍ جديد. */
  days: number | null;
}

export interface AdminHomeData {
  today: string;
  now: string;
  kpis: {
    students: number; newThisMonth: number; circles: number;
    present: number; recorded: number; attendancePct: number | null; avgAttendancePct: number | null;
    mastered: number; hifzFaces: number; reviewFaces: number;
    notUploaded: { circleName: string; timeSlot: TimeSlot; overdue: boolean }[];
    muddakir: { done: number; total: number; shortfall: number; excused: number };
    /** أطوال القوائم نفسها التي تعرضها صفحاتها (src/server/pending.ts). */
    requests: { applications: number; deliveries: number; gifts: number; approvals: number; muddakir: number };
    points: number; pointsSpent: number;
  };
  monthDays: string[];
  uploads: UploadRow[];
  deadline: UploadDeadlineSettings;
  circles: HomeCircle[];
  comparison: CirclesComparison;
  followUp: HomeFollowUp[];
  followUpTotal: number;
  muddakir: { done: number; madeUp: number; shortfall: number; excused: number; open: number; behind: { studentId: string; name: string; supervisorName: string | null; days: number }[] };
  khatmah: { studentId: string; name: string; circleName: string; memorizedPct: number; remainingFaces: number; khatm: KhatmResult | null }[];
  programs: { maraqi: number; qaidah: number; awaitingTest: number; completed: number; avgAge: number | null; withGuardian: number; juz: number };
  stars: { studentId: string; name: string; circleName: string; mastered: number; sessions: number; points: number }[];
  event: null | {
    title: string; place: string; departureAt: string; returnAt: string | null; meetingPoint: string | null;
    supervisors: number; consentDeadline: string; approved: number; total: number;
    circles: { name: string; approved: number; total: number }[];
  };
  requests: { kind: "application" | "purchase" | "gift" | "approval" | "muddakir"; id: string; label: string | null; sub: string | null; points: number | null; at: string }[];
  notes: { id: string; studentName: string; authorName: string; category: NoteCategory; body: string }[];
  week: { kind: "event" | "stageExam" | "lateDelivery"; date: string | null; title: string | null; count: number | null }[];
  market: { toDeliver: number; awaitingGuardian: number; spentThisWeek: number; soldOut: number };
}

export async function getAdminHome(viewer: PendingViewer, now: Date = new Date(), db: PrismaClient = prisma): Promise<AdminHomeData> {
  const today = makkahDayDate(now);
  const todayDate = makkahDayStart(now);
  const { start: dayStart, end: dayEnd } = makkahDayBounds(today);
  const weekStartIso = addDays(today, -todayDate.getUTCDay()); // الأحد
  const weekStart = makkahDayBounds(weekStartIso).start;
  const weekEnd = makkahDayBounds(addDays(weekStartIso, 7)).start;
  const calendar = await classCalendar(db, now);
  const off = !calendar.isClassDay(today);
  const month = hijriMonthDays(today);
  const monthDays = month.filter((d) => calendar.isClassDay(d));
  const monthStart = makkahDayBounds(month[0]).start;

  const circles = (await db.circle.findMany({
    where: { deletedAt: null },
    orderBy: { nameAr: "asc" },
    select: {
      id: true, nameAr: true, timeSlot: true, program: { select: { key: true } },
      teachers: { where: { endedAt: null }, take: 1, select: { teacher: { select: { nameAsInId: true } } } },
    },
  })).map((c) => ({
    id: c.id, nameAr: c.nameAr, timeSlot: c.timeSlot,
    programKey: c.program?.key ?? null, teacherName: c.teachers[0]?.teacher.nameAsInId ?? "—",
  }));
  const disabled = await getDisabledCircles(db);
  const students = await getActiveStudentsInCircles(circles.map((c) => c.id), db);
  const ids = students.map((s) => s.studentId);
  const byId = new Map(students.map((s) => [s.studentId, s]));

  const [
    uploads, deadline, attendance, sessions, qaidah, tracks, points, spent, newThisMonth, recentAttendance,
    follow, awaiting, frontierSessions, placements, faces, people,
    pending, purchaseRequests,
    notes, exams, event, soldOut, comparison,
  ] = await Promise.all([
    getUploadTable(circles.filter((c) => !disabled.has(c.id)), monthDays, now, db),
    getUploadDeadlineSettings(db),
    db.attendance.findMany({ where: { studentId: { in: ids }, date: calendar.dates({ gte: todayDate, lte: todayDate }) }, select: { studentId: true, status: true } }),
    db.dailySession.findMany({
      where: { studentId: { in: ids }, date: calendar.dates({ gte: new Date(`${weekStartIso}T00:00:00Z`), lte: todayDate }) },
      select: { studentId: true, date: true, hifzMastered: true, tarseekhDone: true, murajaahCount: true },
    }),
    db.qaidahDailyEval.findMany({
      where: { studentId: { in: ids }, date: calendar.dates({ gte: new Date(`${weekStartIso}T00:00:00Z`), lte: todayDate }) },
      select: { studentId: true, date: true, result: true },
    }),
    db.trackAssignment.findMany({ where: { studentId: { in: ids }, endedAt: null }, select: { studentId: true, track: { select: { linesPerDay: true } } } }),
    db.pointTransaction.findMany({ where: { createdAt: { gte: weekStart, lt: dayEnd }, amount: { gt: 0 }, pointItemId: { not: TRIP_REFUND_ITEM_ID } }, select: { studentId: true, amount: true, createdAt: true } }),
    db.purchase.findMany({ where: { createdAt: { gte: weekStart, lt: dayEnd } }, select: { id: true, pricePaid: true, createdAt: true } }).then((rows) => withoutRefunded(db, rows)),
    db.enrollment.findMany({ where: { studentId: { in: ids }, endedAt: null, startedAt: { gte: monthStart } }, select: { studentId: true }, distinct: ["studentId"] }),
    db.attendance.groupBy({ by: ["date", "status"], where: { date: calendar.dates({ gte: new Date(`${addDays(today, -30)}T00:00:00Z`), lte: todayDate }) }, _count: { _all: true } }),
    buildFollowUp(students, todayDate, db),
    db.student.findMany({
      where: { deletedAt: null, state: { in: [StudentState.AWAITING_READING_TEST, StudentState.PENDING_ACCEPTANCE] } },
      select: { id: true, state: true, user: { select: { nameAsInId: true, gender: true } } },
    }),
    db.dailySession.findMany({
      where: { studentId: { in: ids }, hifzMastered: true, hifzToSurah: { not: null } },
      select: { studentId: true, hifzToSurah: true, hifzToAyah: true },
    }),
    db.maraqiPlacement.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, reachedSurah: true, reachedAyah: true } }),
    db.mushafFace.findMany({ orderBy: { page: "asc" } }),
    db.student.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, user: { select: { birthDate: true, gender: true } },
        guardians: { where: { status: "ACTIVE" }, select: { guardian: { select: { phone: true } } } },
      },
    }),
    listPendingFor(viewer, db),
    db.purchaseRequest.count({ where: { status: PurchaseRequestStatus.PENDING_GUARDIAN } }),
    db.studentNote.findMany({
      where: { status: NoteStatus.NEW }, orderBy: { createdAt: "desc" }, take: LIST_MAX,
      select: { id: true, body: true, category: true, student: { select: { user: { select: { nameAsInId: true } } } }, author: { select: { nameAsInId: true } } },
    }),
    db.stageExam.count({ where: { status: StageExamStatus.IN_PROGRESS } }),
    db.eventMeta.findFirst({ where: { publishedAt: { not: null }, departureAt: { gte: now } }, orderBy: { departureAt: "asc" } }),
    db.marketItem.count({ where: { deletedAt: null, active: true, itemType: MarketItemType.PRODUCT, approvalStatus: MarketItemApproval.APPROVED, stock: 0 } }),
    getCirclesComparison(circles, now, db),
  ]);

  const linesOf = new Map(tracks.map((t) => [t.studentId, t.track.linesPerDay]));
  const facesPerUnit = (id: string) => (linesOf.get(id) ?? 0) / LINES_PER_FACE;
  const presentIds = new Set(attendance.filter((a) => PRESENT_STATUSES.includes(a.status)).map((a) => a.studentId));
  const sessionsToday = sessions.filter((s) => isoOf(s.date) === today);
  const masteredToday = new Set([
    ...sessionsToday.filter((s) => s.hifzMastered).map((s) => s.studentId),
    ...qaidah.filter((q) => isoOf(q.date) === today && q.result === QaidahEvalResult.MASTERED).map((q) => q.studentId),
  ]);
  const pointsToday = new Map<string, number>();
  const pointsWeek = new Map<string, number>();
  for (const p of points) {
    pointsWeek.set(p.studentId, (pointsWeek.get(p.studentId) ?? 0) + p.amount);
    if (p.createdAt >= dayStart) pointsToday.set(p.studentId, (pointsToday.get(p.studentId) ?? 0) + p.amount);
  }
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const reviewFacesOf = (rows: typeof sessions) => Math.round(sum(rows.map((s) => (s.murajaahCount ?? 0) * facesPerUnit(s.studentId))));

  // ── الحلقات اليوم ──
  const uploadToday = new Map(uploads.map((u) => [u.circleId, { cell: u.cells.find((c) => c.date === today), overdue: now.getTime() > Date.parse(u.todayDeadline) }]));
  const homeCircles: HomeCircle[] = circles.map((c) => {
    const mine = new Set(students.filter((s) => s.circleId === c.id).map((s) => s.studentId));
    const sess = sessionsToday.filter((s) => mine.has(s.studentId));
    const tarseekh = sess.filter((s) => s.tarseekhDone !== null);
    const up = uploadToday.get(c.id);
    const upload = up?.cell?.status ?? (off ? "off" : "none");
    return {
      id: c.id, name: c.nameAr, teacherName: c.teacherName, timeSlot: c.timeSlot, programKey: c.programKey,
      total: mine.size,
      present: [...mine].filter((id) => presentIds.has(id)).length,
      mastered: [...mine].filter((id) => masteredToday.has(id)).length,
      tarseekhPct: pct(tarseekh.filter((s) => s.tarseekhDone).length, tarseekh.length),
      reviewFaces: reviewFacesOf(sess),
      points: sum([...mine].map((id) => pointsToday.get(id) ?? 0)),
      upload, uploadedAt: up?.cell?.uploadedAt ?? null, overdue: upload === "today" && !!up?.overdue,
    };
  });

  // ── متوسّط الحضور في آخر ١٤ يوم حلقة ──
  const perDay = new Map<string, { p: number; t: number }>();
  for (const r of recentAttendance) {
    const d = perDay.get(isoOf(r.date)) ?? { p: 0, t: 0 };
    d.t += r._count._all;
    if (PRESENT_STATUSES.includes(r.status)) d.p += r._count._all;
    perDay.set(isoOf(r.date), d);
  }
  const attendance14 = [...perDay].sort(([a], [b]) => a.localeCompare(b)).slice(-14).map(([date, v]) => ({ date, pct: pct(v.p, v.t) ?? 0 }));

  // ── يحتاجون متابعة: الأشدّ أوّلاً، وسببٌ واحد لكلّ طالب ──
  const personOf = new Map(people.map((p) => [p.id, p]));
  const order: HomeFollowCode[] = ["ABSENT_CONSECUTIVE", "REPEATED_SECTION", "AWAITING_READING", "AWAITING_ACCEPTANCE", "AWAITING_PACE", "NO_TRACK", "NO_GUARDIAN", "NO_HIFZ_PROGRESS"];
  const followUp: HomeFollowUp[] = [
    ...follow.map((f) => {
      const code = order.find((o) => f.reasons.includes(o as FollowUpCode)) ?? f.reasons[0];
      const person = personOf.get(f.studentId);
      const guardians = person?.guardians ?? [];
      return {
        studentId: f.studentId, name: f.name, circleName: f.circleName, code, gender: person?.user.gender ?? Gender.MALE,
        hasGuardian: guardians.length > 0,
        guardianPhone: guardians.map((g) => g.guardian.phone && phoneForWhatsapp(g.guardian.phone)).find(Boolean) || null,
        days: code === "ABSENT_CONSECUTIVE" ? f.absentDays : code === "NO_HIFZ_PROGRESS" ? f.daysWithoutHifz : null,
      };
    }),
    // من ذُكر أعلاه لا يُكرَّر.
    ...awaiting.filter((s) => !follow.some((f) => f.studentId === s.id)).map((s) => ({
      studentId: s.id, name: s.user.nameAsInId, circleName: null, guardianPhone: null, hasGuardian: false, gender: s.user.gender, days: null,
      code: s.state === StudentState.AWAITING_READING_TEST ? ("AWAITING_READING" as const) : ("AWAITING_ACCEPTANCE" as const),
    })),
  ].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));

  // ── الختمة الأقرب، والمحفوظ بالأوجه (ترتيب مراقي: من الناس صعوداً إلى البقرة) ──
  const frontier = new Map<string, { surah: number; ayah: number }>();
  const reach = (id: string, surah: number, ayah: number) => {
    const cur = frontier.get(id);
    if (!cur || maraqiKey(surah, ayah) > maraqiKey(cur.surah, cur.ayah)) frontier.set(id, { surah, ayah });
  };
  for (const s of frontierSessions) reach(s.studentId, s.hifzToSurah!, s.hifzToAyah ?? 1);
  for (const p of placements) if (p.reachedSurah) reach(p.studentId, p.reachedSurah, p.reachedAyah ?? 1);
  const pageOf = (surah: number, ayah: number): number =>
    faces.find((f) => surah < f.toSurah || (surah === f.toSurah && ayah <= f.toAyah))?.page ?? FACES_TOTAL;
  const memorized = new Map<string, number>();
  if (faces.length) {
    for (const [id, at] of frontier) {
      const before = at.surah === 1 ? FACES_TOTAL - 1 : pageOf(at.surah, 1) - 2; // ما قبل السورة، بلا الفاتحة
      const restOfSurah = (at.surah === 114 ? FACES_TOTAL : pageOf(at.surah + 1, 1)) - pageOf(at.surah, at.ayah);
      memorized.set(id, Math.min(FACES_TOTAL, Math.max(0, FACES_TOTAL - before - restOfSurah)));
    }
  }
  const nearest = [...memorized]
    .filter(([id, n]) => n < FACES_TOTAL && byId.get(id)?.state === StudentState.IN_MARAQI)
    .sort((a, b) => b[1] - a[1]).slice(0, 4);
  const estimate = nearest[0] ? await estimateKhatmDate(nearest[0][0], now, db) : null;

  // ── مُدَّكِر اليوم ──
  const [profiles, muddakirDays] = await Promise.all([
    db.muddakirProfile.findMany({ select: { studentId: true } }),
    db.muddakirDay.findMany({ where: { dayDate: { gte: new Date(`${addDays(today, -7)}T00:00:00Z`), lte: todayDate } }, select: { studentId: true, dayDate: true, status: true } }),
  ]);
  const count = (...st: MuddakirDayStatus[]) => muddakirDays.filter((d) => isoOf(d.dayDate) === today && st.includes(d.status)).length;
  const md = {
    done: count(MuddakirDayStatus.COMPLETE), madeUp: count(MuddakirDayStatus.MADE_UP),
    shortfall: count(MuddakirDayStatus.SHORTFALL, MuddakirDayStatus.PENDING_MAKEUP), excused: count(MuddakirDayStatus.EXCUSED),
  };
  const behindDays = new Map<string, number>();
  for (const d of muddakirDays) if (d.status === MuddakirDayStatus.SHORTFALL) behindDays.set(d.studentId, (behindDays.get(d.studentId) ?? 0) + 1);
  const behind = [...behindDays].sort((a, b) => b[1] - a[1]).slice(0, 4);

  // ── أسماءٌ تلزم الأقسام الباقية ──
  const starIds = [...pointsWeek].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id]) => id);
  const nameIds = [...new Set([...behind.map(([id]) => id), ...starIds])];
  const [names, supervisions, items, consents] = await Promise.all([
    db.student.findMany({ where: { id: { in: nameIds } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.muddakirSupervision.findMany({ where: { studentId: { in: behind.map(([id]) => id) }, endedAt: null }, select: { studentId: true, supervisorId: true } }),
    event ? db.marketItem.findMany({ where: { id: event.marketItemId }, select: { id: true, nameAr: true } }) : [],
    event ? db.eventConsent.findMany({ where: { eventMetaId: event.id, decision: ConsentDecision.APPROVED }, select: { studentId: true } }) : [],
  ]);
  const supervisors = await db.user.findMany({ where: { id: { in: supervisions.map((s) => s.supervisorId) } }, select: { id: true, nameAsInId: true } });
  const nameOf = new Map(names.map((n) => [n.id, n.user.nameAsInId]));
  const itemName = new Map(items.map((i) => [i.id, i.nameAr]));
  const supervisorOf = (id: string) => supervisors.find((u) => u.id === supervisions.find((s) => s.studentId === id)?.supervisorId)?.nameAsInId ?? null;

  // ── الفعاليّة القادمة ──
  const consented = new Set(consents.map((c) => c.studentId));
  const eventCircles = event
    ? homeCircles.filter((c) => !event.targetCircleIds.length || event.targetCircleIds.includes(c.id)).map((c) => ({
        name: c.name, total: c.total, approved: students.filter((s) => s.circleId === c.id && consented.has(s.studentId)).length,
      }))
    : [];

  // ── ما ينتظر هذا المدير: الأقدم من كلّ نوع، والعدد كاملاً في المؤشّر ──
  const { applications, deliveries, gifts, approvals, muddakir: muddakirRequests } = pending;
  const oldest = <T,>(rows: T[], at: (r: T) => Date) => rows.reduce((a, b) => (at(b) < at(a) ? b : a), rows[0]);
  const approvalRows = [
    ...approvals.transitions.map((a) => ({ ...a, kind: "STAGE_TRANSITION", name: a.studentName })),
    ...approvals.graduations.map((a) => ({ ...a, kind: "GRADUATION", name: a.studentName })),
    ...approvals.others,
  ].sort((a, b) => a.proposedAt.localeCompare(b.proposedAt));
  const requests: AdminHomeData["requests"] = [
    ...applications.slice(0, 2).map((a) => ({ kind: "application" as const, id: a.id, label: a.name, sub: null, points: null, at: new Date(a.createdAt).toISOString() })),
    ...approvalRows.slice(0, 2).map((a) => ({ kind: "approval" as const, id: a.approvalId, label: a.name, sub: a.kind, points: null, at: a.proposedAt })),
    ...muddakirRequests.slice(0, 1).map((r) => ({ kind: "muddakir" as const, id: r.id, label: null, sub: null, points: null, at: r.requestedAt.toISOString() })),
    ...(deliveries.length ? [oldest(deliveries, (d) => d.createdAt)] : []).map((p) => ({ kind: "purchase" as const, id: p.id, label: p.itemName, sub: p.studentName, points: p.pricePaid, at: p.createdAt.toISOString() })),
    ...gifts.slice(0, 1).map((g) => ({ kind: "gift" as const, id: g.id, label: g.nameAr, sub: null, points: g.proposedPricePoints, at: g.createdAt.toISOString() })),
  ];

  const lateDeliveries = deliveries.filter((d) => dayDiff(today, makkahDayDate(d.createdAt)) > 7).length;
  const week: AdminHomeData["week"] = [
    ...(exams ? [{ kind: "stageExam" as const, date: null, title: null, count: exams }] : []),
    ...(event && event.departureAt < weekEnd ? [{ kind: "event" as const, date: makkahDayDate(event.departureAt), title: itemName.get(event.marketItemId) ?? event.place, count: null }] : []),
    ...(lateDeliveries ? [{ kind: "lateDelivery" as const, date: null, title: null, count: lateDeliveries }] : []),
  ];

  const ages = people.flatMap((p) => (p.user.birthDate ? [computeAge(p.user.birthDate, now)] : []));
  const states = (...st: StudentState[]) => students.filter((s) => st.includes(s.state)).length;
  const past = attendance14.filter((d) => d.date !== today);

  return {
    today, now: now.toISOString(), monthDays, uploads, deadline, circles: homeCircles, comparison,
    kpis: {
      students: students.length, newThisMonth: newThisMonth.length, circles: circles.length,
      present: presentIds.size, recorded: attendance.length, attendancePct: attendance.length ? pct(presentIds.size, students.length) : null,
      avgAttendancePct: past.length ? Math.round(sum(past.map((d) => d.pct)) / past.length) : null,
      mastered: masteredToday.size,
      hifzFaces: Math.round(sum(sessionsToday.filter((s) => s.hifzMastered).map((s) => facesPerUnit(s.studentId)))),
      reviewFaces: reviewFacesOf(sessionsToday),
      notUploaded: homeCircles.filter((c) => c.upload === "today").map((c) => ({ circleName: c.name, timeSlot: c.timeSlot, overdue: c.overdue })),
      muddakir: { done: md.done + md.madeUp, total: profiles.length, shortfall: md.shortfall, excused: md.excused },
      requests: { applications: applications.length, deliveries: deliveries.length, gifts: gifts.length, approvals: approvalRows.length, muddakir: muddakirRequests.length },
      points: sum([...pointsToday.values()]),
      pointsSpent: sum(spent.filter((p) => p.createdAt >= dayStart).map((p) => p.pricePaid)),
    },
    followUp: followUp.slice(0, LIST_MAX), followUpTotal: followUp.length,
    muddakir: {
      ...md, open: Math.max(0, profiles.length - md.done - md.madeUp - md.shortfall - md.excused),
      behind: behind.map(([id, days]) => ({ studentId: id, name: nameOf.get(id) ?? "—", supervisorName: supervisorOf(id), days })),
    },
    khatmah: nearest.map(([id, n], i) => ({
      studentId: id, name: byId.get(id)!.name, circleName: byId.get(id)!.circleName,
      memorizedPct: Math.floor((n / FACES_TOTAL) * 100), remainingFaces: FACES_TOTAL - n,
      khatm: i === 0 ? estimate : null,
    })),
    programs: {
      maraqi: states(StudentState.IN_MARAQI), qaidah: states(StudentState.IN_QAIDAH),
      awaitingTest: states(StudentState.AWAITING_PACE_TEST, StudentState.PACE_RETEST_SCHEDULED) + awaiting.filter((s) => s.state === StudentState.AWAITING_READING_TEST).length,
      completed: states(StudentState.COMPLETED),
      avgAge: ages.length ? Math.round((sum(ages) / ages.length) * 10) / 10 : null,
      withGuardian: people.filter((p) => p.guardians.length > 0).length,
      juz: Math.floor(sum([...memorized.values()]) / FACES_PER_JUZ),
    },
    stars: starIds.map((id) => {
      const s = byId.get(id);
      const days = [...sessions.filter((x) => x.studentId === id && x.hifzMastered !== null).map((x) => x.hifzMastered), ...qaidah.filter((x) => x.studentId === id && x.result !== QaidahEvalResult.DEFERRED).map((x) => x.result === QaidahEvalResult.MASTERED)];
      return { studentId: id, name: nameOf.get(id) ?? "—", circleName: s?.circleName ?? "", mastered: days.filter(Boolean).length, sessions: days.length, points: pointsWeek.get(id) ?? 0 };
    }),
    event: event && {
      title: itemName.get(event.marketItemId) ?? event.place, place: event.place, departureAt: event.departureAt.toISOString(),
      returnAt: event.returnAt?.toISOString() ?? null, meetingPoint: event.meetingPoint, supervisors: event.supervisorNames.length,
      consentDeadline: event.consentDeadline.toISOString(), circles: eventCircles,
      approved: sum(eventCircles.map((c) => c.approved)), total: sum(eventCircles.map((c) => c.total)),
    },
    requests,
    notes: notes.map((n) => ({ id: n.id, body: n.body, category: n.category, studentName: n.student.user.nameAsInId, authorName: n.author.nameAsInId })),
    week,
    market: { toDeliver: deliveries.length, awaitingGuardian: purchaseRequests, spentThisWeek: sum(spent.map((p) => p.pricePaid)), soldOut },
  };
}
