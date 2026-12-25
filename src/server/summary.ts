import { enrolledIn, studentIn } from "./admin-modes";
import {
  type PrismaClient,
  Role,
  StudentState,
} from "@prisma/client";

import { serverText } from "@/i18n/server";
import { prisma } from "@/lib/prisma";
import { makkahDayStart } from "@/lib/makkah-day";
import { type Actor } from "./auth";
import { countPendingApplications } from "./application";
import { listReadyForHasad } from "./hasad";
import { listPendingApprovals } from "./pending";
import { classCalendar } from "./class-days";

// ملخّص الصفحة الرئيسة (المرحلة ٥): أرقامٌ قليلةٌ حسب الدور، وكلٌّ منها بابٌ لإجراء،
// مع «خطوةٍ تالية» واحدةٍ يقترحها النظام — لا يعرض أرقامًا فقط، ولا يترك الشاشة فارغة.
// عرضٌ للقراءة فقط: لا يغيّر شيئًا في القاعدة.

type Tone = "primary" | "bronze" | "success" | "danger";

export interface SummaryCard {
  key: string;
  label: string;
  value: string;
  hint?: string;
  tone: Tone;
  href: string;
}

export interface NextStep {
  title: string;
  cta: string;
  href: string;
  tone: "primary" | "bronze" | "success";
}

export interface Summary {
  scope: "manager" | "teacher" | "reciter" | "student";
  greeting: string;
  nextStep: NextStep;
  cards: SummaryCard[];
  /** بيانات إضافية تخصّ السياق — تُستخدَم في homeFor بدون استعلامٍ إضافيّ. */
  meta?: { teacherCircleCount?: number };
}

const ar = (n: number): string => String(n);
const frac = (a: number, b: number): string => `${ar(a)}/${ar(b)}`;

// الطلاب «الفعّالون» — في مسار التعلّم (لا المقدَّم ولا المرفوض ولا المنسحب).
const ACTIVE_STUDENT_STATES: StudentState[] = [
  StudentState.AWAITING_READING_TEST,
  StudentState.IN_QAIDAH,
  StudentState.AWAITING_PACE_TEST,
  StudentState.PACE_RETEST_SCHEDULED,
  StudentState.IN_MARAQI,
  StudentState.COMPLETED,
];

/** الملخّص حسب الدور (الأعلى صلاحيّةً يُقدَّم — كترتيب القوائم). يكفيه الهويّة والأدوار. */
export async function getSummary(actor: Pick<Actor, "id" | "roles">, db: PrismaClient = prisma): Promise<Summary> {
  const has = (r: Role) => actor.roles.includes(r);
  const today = makkahDayStart(new Date()); // يوم مكّة (مفتاح DailySession.date وعدّ حضور اليوم)

  const off = !!(await classCalendar(db)).noClass(today);

  if (has(Role.CIRCLE_MANAGER) || has(Role.SUPER_ADMIN)) return managerSummary(db, today, off);
  if (has(Role.TEACHER)) return teacherSummary(db, actor.id, today, off);
  if (has(Role.RECITER)) return reciterSummary(db, actor.id);
  return studentSummary(db, actor.id);
}

async function managerSummary(db: PrismaClient, today: Date, off: boolean): Promise<Summary> {
  const t = await serverText();
  const [students, circlesTotal, { pending: pendingApps }, pendingApprovals, recordedRows] = await Promise.all([
    db.student.count({ where: { deletedAt: null, ...studentIn("circles"), state: { in: ACTIVE_STUDENT_STATES } } }),
    db.circle.count({ where: { deletedAt: null } }),
    countPendingApplications(db),
    listPendingApprovals("circles", db).then((a) => a.transitions.length + a.graduations.length + a.others.length),
    db.attendance.findMany({ where: { date: today, student: studentIn("circles") }, select: { circleId: true }, distinct: ["circleId"] }),
  ]);
  const recorded = recordedRows.length;
  const missing = off ? 0 : Math.max(0, circlesTotal - recorded);

  const cards: SummaryCard[] = [
    { key: "students", label: t("students"), value: ar(students), hint: t("inLearning"), tone: "primary", href: "/admin/students" },
    { key: "circles", label: t("circles"), value: ar(circlesTotal), tone: "bronze", href: "/admin/circles" },
    { key: "apps", label: t("pendingApps"), value: ar(pendingApps), hint: pendingApps ? t("statePENDING_ACCEPTANCE") : t("nothingNew"), tone: pendingApps ? "danger" : "success", href: "/admin/applications" },
    { key: "approvals", label: t("pendingApprovals"), value: ar(pendingApprovals), hint: pendingApprovals ? t("awaitingYou") : t("nothingNew"), tone: pendingApprovals ? "danger" : "success", href: "/admin/approvals" },
    { key: "attendance", label: t("todayAttendance"), value: off ? "—" : frac(recorded, circlesTotal), hint: off ? t("noCirclesToday") : t("circlesRecorded"), tone: circlesTotal > 0 && missing > 0 ? "primary" : "success", href: "/admin/attendance" },
  ];

  let nextStep: NextStep;
  if (pendingApps > 0) {
    nextStep = { title: t("nextApps", { n: pendingApps }), cta: t("nextAppsCta"), href: "/admin/applications", tone: "primary" };
  } else if (pendingApprovals > 0) {
    nextStep = { title: t("nextApprovals", { n: pendingApprovals }), cta: t("nextApprovalsCta"), href: "/admin/approvals", tone: "primary" };
  } else if (circlesTotal > 0 && missing > 0) {
    nextStep = { title: t("nextMissing", { n: missing, total: circlesTotal }), cta: t("nextMissingCta"), href: "/admin/attendance", tone: "bronze" };
  } else {
    nextStep = { title: t("nextNothing"), cta: t("nextNothingCta"), href: "/admin/students", tone: "success" };
  }

  return { scope: "manager", greeting: t("greetManager"), nextStep, cards };
}

async function teacherSummary(db: PrismaClient, teacherId: string, today: Date, off: boolean): Promise<Summary> {
  const t = await serverText();
  const myCircles = await db.circleTeacher.findMany({ where: { teacherId, endedAt: null }, select: { circleId: true } });
  const circleIds = myCircles.map((c) => c.circleId);

  const [studentsCount, recordedRows, sessionsToday] = await Promise.all([
    db.enrollment.count({ where: { circleId: { in: circleIds }, ...enrolledIn("circles") } }),
    db.attendance.findMany({ where: { circleId: { in: circleIds }, date: today, student: studentIn("circles") }, select: { circleId: true }, distinct: ["circleId"] }),
    db.dailySession.count({ where: { circleId: { in: circleIds }, date: today, student: studentIn("circles") } }),
  ]);
  const recorded = recordedRows.length;
  const missing = off ? 0 : Math.max(0, circleIds.length - recorded);

  const cards: SummaryCard[] = [
    { key: "circles", label: t("myCircles"), value: ar(circleIds.length), tone: "bronze", href: "/admin/circles" },
    { key: "students", label: t("myCirclesStudents"), value: ar(studentsCount), tone: "primary", href: "/admin/circles" },
    { key: "attendance", label: t("todayAttendance"), value: off ? "—" : frac(recorded, circleIds.length), hint: off ? t("noCirclesToday") : t("circlesRecorded"), tone: circleIds.length > 0 && missing > 0 ? "primary" : "success", href: "/admin/attendance" },
    { key: "session", label: t("todaySessions"), value: off ? "—" : ar(sessionsToday), hint: t("recorded"), tone: "bronze", href: "/admin/session" },
  ];

  let nextStep: NextStep;
  if (circleIds.length === 0) {
    nextStep = { title: t("noCircleYet"), cta: t("noCircleYetCta"), href: "/admin/circles", tone: "primary" };
  } else if (missing > 0) {
    nextStep = { title: t("teacherMissing", { n: missing }), cta: t("teacherMissingCta"), href: "/admin/attendance", tone: "primary" };
  } else if (off) {
    nextStep = { title: t("noCirclesToday"), cta: t("studentJourney"), href: "/admin/report", tone: "success" };
  } else {
    nextStep = { title: t("attendanceDone"), cta: t("attendanceDoneCta"), href: "/admin/session", tone: "bronze" };
  }

  return { scope: "teacher", greeting: t("greetTeacher"), nextStep, cards, meta: { teacherCircleCount: circleIds.length } };
}

async function reciterSummary(db: PrismaClient, reciterId: string): Promise<Summary> {
  const t = await serverText();
  const ready = await listReadyForHasad(reciterId, db);
  const cards: SummaryCard[] = [
    { key: "ready", label: t("readyHasad"), value: ar(ready.length), hint: t("declaredReady"), tone: ready.length ? "bronze" : "success", href: "/admin/hasad" },
  ];
  const nextStep: NextStep = ready.length
    ? { title: t("nextHasad", { n: ready.length }), cta: t("nextHasadCta"), href: "/admin/hasad", tone: "bronze" }
    : { title: t("noHasad"), cta: t("noHasadCta"), href: "/admin/hasad", tone: "success" };
  return { scope: "reciter", greeting: t("greetReciter"), nextStep, cards };
}

async function studentSummary(db: PrismaClient, userId: string): Promise<Summary> {
  const t = await serverText();
  const student = await db.student.findUnique({ where: { userId }, select: { state: true } });

  // لا دور له ولا سجلّ طالب: لا يُدلّ على «صفحتي»، فهي لصاحب السجلّ وحده.
  if (!student) {
    return {
      scope: "student",
      greeting: t("welcome"),
      nextStep: { title: t("noTask"), cta: t("refresh"), href: "/", tone: "primary" },
      cards: [],
    };
  }

  const state = student.state;
  const cards: SummaryCard[] = [
    { key: "state", label: t("myState"), value: t(`state${state}`), tone: "primary", href: "/me" },
    { key: "civil", label: t("ladder"), value: t("open"), hint: t("qaidah"), tone: "bronze", href: "/programs/civil-base" },
    { key: "maraqi", label: t("maraqi"), value: t("open"), hint: t("hifzStages"), tone: "bronze", href: "/programs/maraqi" },
  ];

  let nextStep: NextStep;
  if (state === StudentState.IN_QAIDAH) {
    nextStep = { title: t("nextQaidah"), cta: t("nextQaidahCta"), href: "/programs/civil-base", tone: "primary" };
  } else if (state === StudentState.IN_MARAQI) {
    nextStep = { title: t("nextMaraqi"), cta: t("nextMaraqiCta"), href: "/programs/maraqi", tone: "primary" };
  } else if (state === StudentState.COMPLETED || state === StudentState.GRADUATED) {
    nextStep = { title: t("nextDone"), cta: t("openMyPage"), href: "/me", tone: "success" };
  } else {
    nextStep = { title: t("yourState", { state: t(`state${state}`) }), cta: t("openMyPage"), href: "/me", tone: "primary" };
  }

  return { scope: "student", greeting: t("welcome"), nextStep, cards };
}
