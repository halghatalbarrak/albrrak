// تسعير البيدر (قرار المدير، ديسمبر ٢٠٢٦): النقاط = السعر بالريال + الإضافة، ولا تزيد على الحدّ الأعلى.
export interface MarketPricing {
  /** ما يُضاف إلى السعر بالريال. */
  add: number;
  /** أعلى نقاطٍ يقترحها التسعير. */
  cap: number;
  /** ميزانية السنة بالريال. */
  budget: number;
}
export const DEFAULT_PRICING: MarketPricing = { add: 200, cap: 3600, budget: 10_000 };

export const pointsFor = (riyal: number, p: Pick<MarketPricing, "add" | "cap">): number => Math.max(1, Math.min(p.cap, Math.ceil(riyal) + p.add));

/** سعرٌ مكتوب: فارغٌ ⟵ null، وما لا يصلح ⟵ NaN. */
export const riyalOf = (text: string): number | null => (text.trim() === "" ? null : Number(text));
