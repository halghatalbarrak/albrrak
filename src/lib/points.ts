// نقاط مُدَّكِر والحصاد (MUDDAKIR_RULES §٧، MARAQI_RULES الحكم ١٠): القيم والحساب، بلا قاعدة بيانات.
// القيم تضبطها الإدارة، وما هنا افتراضها.

export const DEFAULT_POINTS = {
  // الالتزام اليوميّ
  ward: 5, review: 5, missed: 5, returnPercent: 50, streakDays: 7, streakBonus: 20, recitation: 100,
  // اليوم القرآنيّ
  quranAbsent: 100, quranExcellent: 500, quranPass: 100, excellentPerJuz: 2, passPerJuz: 10, minJuz: 1, listener: 5,
  // الحصاد
  hizbPass: 100, hizbExcellent: 200, stagePass: 100, stageExcellent: 500,
};
export type PointsValues = typeof DEFAULT_POINTS;
export type PointsKey = keyof PointsValues;

export const POINT_GROUPS = {
  daily: ["ward", "review", "missed", "returnPercent", "streakDays", "streakBonus", "recitation"],
  quran: ["quranExcellent", "excellentPerJuz", "quranPass", "passPerJuz", "minJuz", "quranAbsent", "listener"],
  hasad: ["hizbPass", "hizbExcellent", "stagePass", "stageExcellent"],
} as const satisfies Record<string, readonly PointsKey[]>;
export type PointGroup = keyof typeof POINT_GROUPS;

/** أدنى ما يُقبل وأعلاه. الصفر يُلغي البند، وعددُ الأيّام والحدودُ لا تكون صفراً. */
export const pointBounds = (k: PointsKey): [number, number] =>
  k === "returnPercent" ? [0, 100] : k === "streakDays" ? [2, 60] : k === "minJuz" || k === "excellentPerJuz" || k === "passPerJuz" ? [1, 100] : [0, 100_000];

export const POINT_RULES = ["WARD", "REVIEW", "STREAK", "RECITATION", "QURAN_ABSENT", "MEETING_ABSENT", "QURAN_DAY", "LISTENER", "HASAD"] as const;
export type PointRule = (typeof POINT_RULES)[number];

export type Facts = Record<string, string | number>;
/** ما تستحقّه حالةٌ واحدة. `code` سببه، والصفر: لم يأخذ، ولماذا. */
export interface PointEntryDraft { rule: PointRule; ref: string; day: string; code: string; amount: number; facts?: Facts }

/** ما يأخذه من أتمّ أسبوعه: ورد كلّ يومٍ ومراجعته، وما فيه من مداومة. يُخصم على غياب اللقاء. */
export const weekTotal = (v: PointsValues): number => (v.ward + v.review) * 7 + v.streakBonus * Math.floor(7 / v.streakDays);

// ── الالتزام اليوميّ ──

export interface DailyInput {
  date: string;
  /** WAIT: لم ينتهِ اليوم أو نافذة قضائه. */
  ward: "DONE" | "MADE_UP" | "MISSED" | "EXCUSED" | "WAIT";
  /** NONE: لا مراجعة عليه يومها. WARD: ورده هو مراجعته (طور التثبيت). */
  review: "DONE" | "MISSED" | "NONE" | "WARD";
}

/**
 * نقاط الأيّام بترتيبها منذ بدأ النظام، حتّى أوّل يومٍ لم يُحسم. المعذور لا كسب له ولا خصم ولا يقطع.
 * «الانقطاع» يومٌ لم يُتمّ فيه شيئاً، وأوّل يومٍ بعده بنصف الدرجة. والمقضيّ يأخذ درجته كاملةً ولا يعيد المداومة.
 */
export function dailyPoints(days: readonly DailyInput[], v: PointsValues): { entries: PointEntryDraft[]; streak: number } {
  const entries: PointEntryDraft[] = [];
  let streak = 0, returning = false;
  for (const { date: day, ward, review } of days) {
    if (ward === "WAIT") break;
    const add = (rule: PointRule, code: string, amount: number, facts?: Facts) => entries.push({ rule, ref: day, day, code, amount, ...(facts ? { facts } : {}) });
    if (ward === "EXCUSED") { add("WARD", "EXCUSED", 0); continue; }
    const wardOk = ward !== "MISSED", madeUp = ward === "MADE_UP";
    const reviewOk = madeUp || review === "DONE" || (review !== "MISSED" && wardOk);
    const half = returning && !madeUp && (wardOk || reviewOk);
    const give = (rule: PointRule, full: number) => {
      const code = madeUp ? "MADE_UP" : half ? "HALF" : rule === "REVIEW" && review === "NONE" ? "NONE_DUE" : "DONE";
      add(rule, code, half ? Math.ceil((full * v.returnPercent) / 100) : full, half ? { full } : undefined);
    };
    if (wardOk) give("WARD", v.ward); else add("WARD", "MISSED", -v.missed, { full: v.ward });
    if (reviewOk) give("REVIEW", v.review); else if (review !== "NONE") add("REVIEW", "MISSED", -v.missed, { full: v.review });
    if (half) returning = false;
    if (!wardOk && !reviewOk) returning = true;
    if (madeUp || !wardOk || !reviewOk) { streak = 0; continue; }
    streak += 1;
    if (streak % v.streakDays === 0) add("STREAK", "FULL", v.streakBonus, { days: v.streakDays });
  }
  return { entries, streak: streak % v.streakDays };
}

// ── اليوم القرآنيّ ──

/** أخطاء الجزء: إلى `excellent` مميز، وإلى `pass` ناجح، وما زاد غير متقن. */
export interface MasteryLimits { excellent: number; pass: number }
export const masteryLimits = (v: PointsValues): MasteryLimits => ({ excellent: v.excellentPerJuz, pass: v.passPerJuz });

/** تقييم ما سُمّع في اليوم كلّه. الحدّ من عدد الأجزاء. */
export function quranDayPoints(juz: number, errors: number, v: PointsValues): { code: "EXCELLENT" | "PASS" | "FAIL" | "SHORT"; amount: number; facts: Facts } {
  const heard = Math.round(juz * 100) / 100;
  const excellentMax = Math.floor(heard * v.excellentPerJuz), passMax = Math.floor(heard * v.passPerJuz);
  const facts = { juz: heard, errors, excellentMax, passMax, min: v.minJuz, excellent: v.quranExcellent };
  if (heard < v.minJuz) return { code: "SHORT", amount: 0, facts };
  if (errors <= excellentMax) return { code: "EXCELLENT", amount: v.quranExcellent, facts };
  if (errors <= passMax) return { code: "PASS", amount: v.quranPass, facts };
  return { code: "FAIL", amount: 0, facts };
}

// ── الحصاد ──

/** نقاط الاستحقاق الواحد: المرحلة تشمل حزبها. null لما لا نقاط له (الفصليّ والطارئ والقرعة). */
export function hasadPoints(kind: string, rank: string, v: PointsValues): { code: string; amount: number; facts: Facts } | null {
  if (kind !== "HIZB" && kind !== "STAGE") return null;
  const excellent = kind === "STAGE" ? v.stageExcellent : v.hizbExcellent;
  if (rank === "FAIL") return { code: `${kind}_FAIL`, amount: 0, facts: {} };
  if (rank === "EXCELLENT") return { code: `${kind}_EXCELLENT`, amount: excellent, facts: {} };
  return { code: `${kind}_PASS`, amount: kind === "STAGE" ? v.stagePass : v.hizbPass, facts: { excellent } };
}
