// توقيع الحافظ: خطوطٌ من نقاطٍ على مساحةٍ ثابتة، [س، ص، س، ص، …]. تُرسم في الشاشة وفي المستند من الأرقام نفسها.

export const PAD = { w: 1000, h: 400 };
export type Stroke = number[];
const MAX_STROKES = 200, MAX_NUMBERS = 8000;
/** أقصر ما يُعدّ توقيعاً، بوحدات المساحة: النقطة والخطّ القصير ليسا توقيعاً. */
const MIN_INK = 150;

export const inkOf = (strokes: readonly Stroke[]): number =>
  strokes.reduce((sum, s) => { for (let i = 2; i < s.length; i += 2) sum += Math.hypot(s[i]! - s[i - 2]!, s[i + 1]! - s[i - 1]!); return sum; }, 0);

export function isSignature(v: unknown): v is Stroke[] {
  if (!Array.isArray(v) || !v.length || v.length > MAX_STROKES) return false;
  let count = 0;
  for (const s of v) {
    if (!Array.isArray(s) || s.length < 2 || s.length % 2 || (count += s.length) > MAX_NUMBERS) return false;
    if (!s.every((n, i) => Number.isInteger(n) && n >= 0 && n <= (i % 2 ? PAD.h : PAD.w))) return false;
  }
  return inkOf(v as Stroke[]) >= MIN_INK;
}

/** مسار SVG للخطّ. */
export const strokePath = (s: Stroke): string => s.reduce((d, n, i) => d + (i % 2 ? ` ${n}` : `${i ? " L" : "M"}${n}`), "") + (s.length === 2 ? " h0" : "");
