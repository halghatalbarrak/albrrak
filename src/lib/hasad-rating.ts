// تقدير أوجه الحصاد (§١٤) — دوالُّ نقيّة تُشارَك بين الواجهة والخادم.
// هذا تقديرُ عرضٍ واقتراح. والمرتبة المعتمدة التي ينتقل بها الطالب تبقى للحكم ٧ (hasad-grading).

export type HasadCounter = "WORD" | "LETTER" | "FORGOTTEN_AYAH" | "HESITATION";
export const HASAD_COUNTERS: readonly HasadCounter[] = ["WORD", "LETTER", "FORGOTTEN_AYAH", "HESITATION"];

export type HasadAutoEvent = "HIZB" | "JUZ" | "BIWEEKLY";
export const HASAD_AUTO_EVENTS: readonly HasadAutoEvent[] = ["HIZB", "JUZ", "BIWEEKLY"];

export type HasadDecisionKey = "CONTINUE" | "RESTART";
/** من أين يبدأ: المقطع المحصود، أو المرحلة، أو الحزب الأكثر أخطاءً. */
export type RestartFrom = "SEGMENT" | "STAGE" | "WORST_HIZB";
export type HasadKind = "AUTO" | "STAGE" | "DRAW";

/** خيارات الإعادة لكلّ وضع: المقطع في التلقائيّ حزبٌ واحد، وفي القرعة أوجهٌ متفرّقة لا بداية لها. */
export const RESTART_OPTIONS: Record<HasadKind, readonly RestartFrom[]> = {
  AUTO: ["SEGMENT", "STAGE"],
  STAGE: ["WORST_HIZB", "STAGE"],
  DRAW: ["WORST_HIZB", "STAGE"],
};

export interface HasadSettings {
  /** متى يُجدوَل الحصاد التلقائيّ. */
  event: HasadAutoEvent;
  /** عدد أوجه حصاد القرعة. */
  drawFaces: number;
  weights: Record<HasadCounter, number>;
  /** أعلى نقاطٍ لكلٍّ من: ممتاز، جيد جداً، جيد. وما زاد يحتاج إعادة. */
  max: [number, number, number];
}

export const DEFAULT_HASAD_SETTINGS: HasadSettings = {
  event: "HIZB",
  drawFaces: 5,
  weights: { WORD: 1, LETTER: 0.5, FORGOTTEN_AYAH: 2, HESITATION: 0.25 },
  max: [1, 3, 5],
};

export type FaceCounts = Record<HasadCounter, number>;
/** ٠ ممتاز · ١ جيد جداً · ٢ جيد · ٣ يحتاج إعادة. */
export type FaceRating = 0 | 1 | 2 | 3;

export function rateFace(c: FaceCounts, s: HasadSettings): FaceRating {
  const points = HASAD_COUNTERS.reduce((sum, k) => sum + c[k] * s.weights[k], 0);
  const i = s.max.findIndex((m) => points <= m);
  return (i === -1 ? 3 : i) as FaceRating;
}

/** أدنى تقدير وجه. */
export const worstRating = (all: readonly FaceRating[]): FaceRating => all.reduce<FaceRating>((w, r) => (r > w ? r : w), 0);
