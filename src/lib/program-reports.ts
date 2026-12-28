// تقريرا الأرقام: اليوم القرآنيّ والشهر الهجريّ. أرقامٌ مجموعة بلا اسمٍ ولا معرّف شخص.
// null: لا بيانات له، فلا يظهر. وصفرٌ من بياناتٍ فعليّة يظهر صفراً.

import type { MasteryLimits } from "./points";

export interface Marks { excellent: number; pass: number; fail: number }
export interface DayReport {
  kind: "day"; id: string; date: string; makeup: boolean;
  juz: number;
  /** الفرق عن اليوم القرآنيّ السابق بالأجزاء. */
  change: number | null;
  attendance: { attended: number; apologised: number; absent: number } | null;
  /** short: حضر ولم يبلغ المقدار الذي يُقيَّم. */
  mastery: (Marks & { short: number }) | null;
  /** حدود المستويات يوم صدوره. */
  limits?: MasteryLimits;
  errorsPerJuz: number | null;
  listeners: number;
  faces: number;
}
export const GOALS = ["faces", "exams", "students"] as const;
export type GoalKey = (typeof GOALS)[number];
export type MonthGoals = Partial<Record<GoalKey, number>>;
export interface MonthReport {
  kind: "month"; id: string;
  /** أوّل أيّام الشهر. */
  date: string;
  /** اليوم، إن لم ينتهِ الشهر. */
  until: string | null;
  newFaces: number | null;
  /** الفرق عن الشهر السابق ٪. */
  change: number | null;
  beneficiaries: number | null; reviewFaces: number | null; attendance: number | null;
  /** الأقدم أوّلاً، والشهر نفسه آخرها. */
  trend: { date: string; faces: number }[];
  khatm: number; stages: number; gifts: number;
  /** أجزاءٌ سُمّعت في الأيّام القرآنيّة. */
  juz?: number | null;
  exams: Marks | null;
  limits?: MasteryLimits;
  /** في تقارير نُشرت قبل أن يُجمع الشهريّ لكلّ البرامج، فتبقى كما نُشرت. */
  muddakir?: { huffaz: number; days: number; juz: number; errorsPerJuz: number | null } | null;
  goals: { date: string; until: string | null; rows: { key: GoalKey; done: number; target: number }[] } | null;
}
export type ProgramReport = DayReport | MonthReport;

export interface ReportsList {
  manage: { day: boolean; month: boolean };
  days: { id: string; date: string; makeup: boolean; published: boolean }[];
  months: { id: string; date: string; complete: boolean; published: boolean }[];
}
export interface ReportView { report: ProgramReport; /** حدوده المحفوظة معه؛ وما نُشر قبل حفظها فالحدود الجارية. */ limits: MasteryLimits; published: boolean; /** تغيّرت الأرقام بعد النشر. */ changed: boolean; /** أهداف الشهر التالي كما أُدخلت. */ goals: MonthGoals | null; /** رقم التواصل على صورة النشر. */ contact?: string | null }

/** أقلّ من هذا قد يدلّ رقمه على صاحبه: لا تقييم ولا أخطاء. */
export const MIN_GROUP = 3;
const one = (x: number) => Math.round(x * 10) / 10;
export const roundJuz = one;
export const perJuz = (errors: number, juz: number, people: number): number | null => (juz > 0 && people >= MIN_GROUP ? one(errors / juz) : null);
/** نسبة التغيّر؛ بلا سابقٍ أو سابقٍ صفرٍ لا مقارنة. */
export const changePct = (now: number, before: number | null): number | null => (before ? Math.round(((now - before) / before) * 100) : null);
