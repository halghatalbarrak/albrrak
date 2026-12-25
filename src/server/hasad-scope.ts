import { MARAQI_SURAH_ORDER } from "@/lib/maraqi-order";
import { aggregateExamRanks, gradeHizbHarvest, type HizbRank } from "./hasad-grading";
import { ayahOrdinal, SURAH_AYAH_COUNTS } from "./quran-ordinal";

// ═══════════════ نطاق الحصاد وتقديره (الحكم ١٠) — دوالُّ نقيّة ═══════════════
//
// النطاق في الأنواع الأربعة واحد: الفاتحة، ثمّ الناس، ثمّ ما بعدها بترتيب الحفظ إلى آخر موضعٍ
// سمّعه الطالب، ولو وقف وسط سورةٍ أو حزب. ثمّ ما حفظه خارج الترتيب بعد موضعه.

export interface Bounds { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }
export interface HizbBounds extends Bounds { id: string; hizb: number; label: string }
export interface StepPart { surah: number; from: number; to: number }
/** وجهٌ يُسمَع: صفحةٌ وما يُسمَع منها. والصفحة التي يقطعها حدُّ حزبٍ أو سورةٍ تعود بما بقي منها. */
export interface ScopeStep { page: number; /** حزبه الذي يُقدَّر معه. */ group: number; parts: StepPart[] }

export interface FindingError { step: number; errorType: "WORD" | "LETTER" | "FORGOTTEN_AYAH"; surah: number; ayah: number; word?: number }
export interface FindingHesitation { step: number; surah?: number; ayah?: number; word?: number }
export interface Findings { errors: FindingError[]; hesitations: FindingHesitation[] }

/** ما يحفظه من سورة: من أوّلها إلى موضعه، وما كان خارج الترتيب. */
function partsOf(surah: number, order: number, upTo: { order: number; ayah: number }, extra: readonly Bounds[]): [number, number][] {
  const last = SURAH_AYAH_COUNTS[surah];
  if (order < upTo.order) return [[1, last]];
  const own: [number, number][] = order === upTo.order ? [[1, Math.min(upTo.ayah, last)]] : [];
  for (const r of extra) {
    if (surah < r.fromSurah || surah > r.toSurah) continue;
    own.push([surah === r.fromSurah ? r.fromAyah : 1, surah === r.toSurah ? Math.min(r.toAyah, last) : last]);
  }
  own.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of own) {
    const prev = out.at(-1);
    if (prev && a <= prev[1] + 1) prev[1] = Math.max(prev[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function buildScope(args: {
  /** مفتاح آخر موضعٍ بترتيب الحفظ. */
  upToKey: number;
  outOfOrder?: readonly Bounds[];
  faces: readonly (Bounds & { page: number })[];
  hizbs: readonly HizbBounds[];
}): ScopeStep[] {
  const spans = <T extends Bounds>(rows: readonly T[]) => rows
    .map((r) => ({ from: ayahOrdinal(r.fromSurah, r.fromAyah), to: ayahOrdinal(r.toSurah, r.toAyah), row: r }))
    .sort((a, b) => a.from - b.from);
  const faces = spans(args.faces), hizbs = spans(args.hizbs);
  const at = <T,>(rows: { from: number; to: number; row: T }[], o: number): T | undefined => {
    let lo = 0, hi = rows.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (rows[m].to < o) lo = m + 1;
      else if (rows[m].from > o) hi = m - 1;
      else return rows[m].row;
    }
    return undefined;
  };

  const upTo = { order: Math.floor(args.upToKey / 100_000), ayah: args.upToKey % 100_000 };
  const steps: ScopeStep[] = [];
  MARAQI_SURAH_ORDER.forEach((surah, order) => {
    for (const [from, to] of partsOf(surah, order, upTo, args.outOfOrder ?? [])) {
      for (let ayah = from; ayah <= to; ayah++) {
        const o = ayahOrdinal(surah, ayah);
        const page = at(faces, o)?.page;
        if (page === undefined) continue;
        const group = surah === 1 ? 0 : at(hizbs, o)?.hizb ?? 0; // الفاتحة تُضمّ إلى ما بعدها أدناه
        const step = steps.at(-1);
        const part = step?.parts.at(-1);
        if (!step || step.page !== page || step.group !== group) steps.push({ page, group, parts: [{ surah, from: ayah, to: ayah }] });
        else if (part!.surah === surah && part!.to === ayah - 1) part!.to = ayah;
        else step.parts.push({ surah, from: ayah, to: ayah });
      }
    }
  });
  const next = steps.find((s) => s.parts[0].surah !== 1);
  return next ? steps.map((s) => (s.parts[0].surah === 1 ? { ...s, group: next.group } : s)) : steps;
}

/** الأحزاب التي يمسّها النطاق. */
export const hizbCountOf = (steps: readonly ScopeStep[]): number => new Set(steps.map((s) => s.group)).size;

/** جلسات الحصاد بعدد الأحزاب: حتى ٢٠ جلسة، و٢١–٤٠ جلستان، وأكثر ثلاث. */
export function sessionsForHizbCount(hizbCount: number): number {
  if (hizbCount <= 20) return 1;
  return hizbCount <= 40 ? 2 : 3;
}

/** آخر وجهٍ مقترحٍ لكلّ جلسة. */
export const sessionEnds = (steps: number, sessions: number): number[] =>
  Array.from({ length: sessions }, (_, i) => Math.ceil((steps * (i + 1)) / sessions) - 1);

/** أين يُسمَع هذا الموضع في النطاق؟ -١ إن لم يكن منه. */
export const stepOfAyah = (steps: readonly ScopeStep[], surah: number, ayah: number): number =>
  steps.findIndex((s) => s.parts.some((p) => p.surah === surah && ayah >= p.from && ayah <= p.to));

/** المرتبة (الحكم ٧ بلا تغيير): لكلّ حزبٍ مرتبته، والنهائيّة أدناها، ورسوب حزبٍ رسوبٌ كلّه. */
export function gradeScope(steps: readonly ScopeStep[], f: Findings): { rank: HizbRank; totalErrors: number; directErrors: number; hesitationErrors: number } {
  const graded = [...new Set(steps.map((s) => s.group))].map((group) => {
    const here = <T extends { step: number }>(rows: readonly T[]) => rows.filter((r) => steps[r.step]?.group === group).map((r) => ({ ...r, faceNo: steps[r.step].page }));
    return gradeHizbHarvest({ errors: here(f.errors), hesitations: here(f.hesitations) });
  });
  const sum = (k: "totalErrors" | "directErrors" | "hesitationErrors") => graded.reduce((n, g) => n + g[k], 0);
  return { rank: aggregateExamRanks(graded.map((g) => g.rank)).finalRank, totalErrors: sum("totalErrors"), directErrors: sum("directErrors"), hesitationErrors: sum("hesitationErrors") };
}
