import { memorizationOrder, stageSequence, type MushafFaceData, type StageBound } from "./mushaf-faces";

// ── مسار الحافظ (§١): الأوجه الباقية بترتيب مجيئها. المحفوظ مجموعةُ أوجهٍ، لا «آخر وجه» ──

/** نطاق أوجهٍ متتالية [من، إلى]، شاملٌ الطرفين. */
export type FaceRange = [number, number];

const span = (a: number, b: number): number[] => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
export const pagesOf = (ranges: readonly FaceRange[]): number[] => ranges.flatMap(([a, b]) => span(a, b));

/** يجمع الأوجه المتتالية نطاقاتٍ، بترتيبها المُعطى. */
export function toRanges(pages: readonly number[]): FaceRange[] {
  const out: FaceRange[] = [];
  for (const p of pages) {
    const last = out[out.length - 1];
    if (last && last[1] === p - 1) last[1] = p;
    else out.push([p, p]);
  }
  return out;
}

/** كلّ الأوجه من `start`: إلى آخر مرحلته، ثمّ أوّلها، ثمّ المراحل التالية في الاتجاه، ثمّ ما قبلها. */
export function pathFrom(stages: readonly StageBound[], fromNas: boolean, start: number): number[] {
  const seq = stageSequence(stages, fromNas);
  const i = seq.findIndex((s) => start >= s.startPage && start <= s.endPage);
  if (i < 0) return memorizationOrder(stages, fromNas);
  const own = seq[i];
  return [
    ...span(start, own.endPage), ...span(own.startPage, start - 1),
    ...[...seq.slice(i + 1), ...seq.slice(0, i)].flatMap((s) => span(s.startPage, s.endPage)),
  ];
}

/**
 * الأوجه غير المحفوظة بترتيب مجيئها. `start` = الوجه الذي اختاره المدير بدايةً للجديد؛ ومن لم يُضبط له
 * (null) يكمل من أبعد محفوظه في اتجاهه.
 */
export function remainingFaces(stages: readonly StageBound[], fromNas: boolean, memorized: ReadonlySet<number>, start: number | null): number[] {
  if (!stages.length) return [];
  const order = memorizationOrder(stages, fromNas);
  const from = start ?? order.findLast((p) => memorized.has(p)) ?? order[0];
  return pathFrom(stages, fromNas, from).filter((p) => !memorized.has(p));
}

/** حصّة يوم: أوجهٌ متتالية في المصحف من أوّل الباقي. فلا تجمع الحصّة موضعين متباعدين. */
export function dayPortion(remaining: readonly number[], track: number, at = 0): number[] {
  const out = remaining.slice(at, at + 1);
  while (out.length && out.length < track && remaining[at + out.length] === out[out.length - 1] + 1) out.push(remaining[at + out.length]);
  return out;
}

/** المراحل بترتيب سردها: مرحلة البداية، ثمّ ما بعدها في الاتجاه، ثمّ ما قبلها إن بقي فيه ناقص. */
export function stagesFrom(stages: readonly StageBound[], fromNas: boolean, memorized: ReadonlySet<number>, start: number): number[] {
  const seq = stageSequence(stages, fromNas);
  const i = Math.max(0, seq.findIndex((s) => start >= s.startPage && start <= s.endPage));
  return [...seq.slice(i), ...seq.slice(0, i).filter((s) => !isWhole(s, memorized))].map((s) => s.stage);
}

export const isWhole = (s: Pick<StageBound, "startPage" | "endPage">, memorized: ReadonlySet<number>): boolean =>
  span(s.startPage, s.endPage).every((p) => memorized.has(p));

/**
 * الأوجه المشتركة بين سورتين على حدّ المحفوظ: جارُها من جهةٍ محفوظٌ ومن الأخرى لا، أو اختيرت السورة
 * طرفَ نطاقٍ وفي وجهها سورةٌ أخرى (`picked`). يقرّرها المدير صراحةً، ولا تُحسم آليّاً.
 */
export function sharedFaces(faces: readonly MushafFaceData[], memorized: ReadonlySet<number>, picked: readonly number[] = []): number[] {
  return faces.filter((f) => {
    if (f.fromSurah === f.toSurah) return false;
    const at = (p: number) => memorized.has(p < 1 || p > faces.length ? f.page : p);
    const before = at(f.page - 1), after = at(f.page + 1);
    return before !== after || (picked.includes(f.page) && !before);
  }).map((f) => f.page);
}
