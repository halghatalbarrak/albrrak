// «أثر عطائك»: أرقامٌ مجموعة بلا اسمٍ ولا معرّف. null: لا بيانات له، أو حُسب من أقلّ من ثلاثة، فلا يظهر.
export const PERIODS = ["week", "month", "quarter", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const READINGS = ["hifz", "tarseekh", "review", "sard"] as const;
export type Reading = (typeof READINGS)[number];

export interface Impact {
  /** أوّل المدّة وآخرها. */
  from: string; to: string;
  pages: number | null; ayahs: number | null; letters: number | null;
  /** الصفحات بحسب نوعها؛ ومجموعها `pages`. */
  parts: Record<Reading, number | null>;
  people: number | null; attendance: number | null; khatm: number | null;
}
export interface Harvest { date: string; makeup: boolean; juz: number; faces: number; attended: number; listeners: number | null; excellent: number | null; pass: number | null }
export interface DonorImpact { periods: Record<Period, Impact>; harvest: Harvest | null }
