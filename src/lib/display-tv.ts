// دوالّ عرض التلفاز النقيّة (ش٤) — قابلةٌ للاختبار بمعزلٍ عن DOM.

import { DECOR } from "./brand-assets";

/** المنصّة ثابتة، والقائمة بعدها تتبدّل كلّ 8 ثوانٍ. */
export const PAGE_SEC = 8;
const PODIUM = 3, LIST_ROWS = 7, RACE_ROWS = 8, MIN_SLIDE_SEC = 5;

/** صفّ القائمة في صفحتها، وعدد صفحاتها. صفحةٌ واحدة على الأقلّ. */
interface PageOf<T> { rows: T[]; pages: number }
const pageOf = <T,>(all: readonly T[], size: number, page: number): PageOf<T> =>
  ({ rows: all.slice(page * size, (page + 1) * size), pages: Math.max(1, Math.ceil(all.length / size)) });

/** منصّة الأوائل (بترتيب العرض 2·1·3، وبعددهم إن قلّوا)، وصفحةٌ من البقيّة. */
export function rankingPage<T>(ranking: readonly T[], page: number): PageOf<T> & { podium: T[] } {
  const [first, second, third] = ranking.slice(0, PODIUM);
  return { podium: [second, first, third].filter((x): x is T => x !== undefined), ...pageOf(ranking.slice(PODIUM), LIST_ROWS, page) };
}
/** صفحةٌ من منافسة الحلقات. */
export const racePage = <T,>(circles: readonly T[], page: number): PageOf<T> => pageOf(circles, RACE_ROWS, page);

/** ما يُعرض في دوره: شريحةٌ، أو صفحةٌ من شريحة. */
export interface Step { idx: number; page: number; ms: number }
type Item = { durationSec: number; ranking?: readonly unknown[]; circles?: readonly unknown[] };

/** دورة الشرائح بصفحاتها، فلا ينتقل العرض قبل أن تظهر القائمة كلّها. */
export function stepsOf(items: readonly Item[]): Step[] {
  return items.flatMap((x, idx) => {
    const pages = x.ranking ? rankingPage(x.ranking, 0).pages : x.circles ? racePage(x.circles, 0).pages : 1;
    const ms = (pages > 1 ? PAGE_SEC : Math.max(MIN_SLIDE_SEC, x.durationSec)) * 1000;
    return Array.from({ length: pages }, (_, page) => ({ idx, page, ms }));
  });
}

/** الخطوة الجارية وما مضى منها وما بقي، من الساعة وحدها: فكلّ من يفتح الشاشة (التلفاز والبثّ المباشر) يرى الشيء نفسه. */
export function stepAt(steps: readonly Step[], elapsedMs: number): { at: number; inMs: number; leftMs: number } {
  if (steps.length < 2) return { at: 0, inMs: 0, leftMs: Infinity };
  const total = steps.reduce((sum, x) => sum + x.ms, 0);
  let inMs = ((elapsedMs % total) + total) % total, at = 0;
  while (inMs >= steps[at]!.ms) inMs -= steps[at++]!.ms;
  return { at, inMs, leftMs: steps[at]!.ms - inMs };
}

/** خلفيّة شاشة البيت: المرفوعة من الإدارة إن وُجدت، وإلّا الافتراضيّة. والفيديو يُعرض عنصرَ <video>. */
export function pickBackground(background: { url: string; type: "IMAGE" | "VIDEO" } | null): { image: string | null; video: string | null } {
  if (background?.type === "VIDEO") return { image: null, video: background.url };
  return { image: background?.url ?? DECOR.homeScreen, video: null };
}
