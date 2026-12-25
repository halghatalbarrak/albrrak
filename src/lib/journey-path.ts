// مواضع محطّات خريطة «رحلتي» على صورتها (journey.map): النسبة من العرض، ومن الارتفاع من الأعلى.
// تبدأ من أسفل الطريق. من يستبدل الصورة يُبقي طريقها على هذه المواضع.
export const JOURNEY_PATH: readonly (readonly [number, number])[] = [
  [48.7, 95.3], [61.8, 92.2], [71.2, 88.1], [62.6, 84.6], [38.4, 82.1], [30.4, 78.6], [48.7, 72.8], [62.1, 71.2],
  [70.8, 66.5], [64.1, 62], [51.5, 60.7], [37.9, 59], [29.4, 55.6], [34.3, 51], [47.4, 48.9], [60.3, 47.6],
  [68.3, 43.4], [49, 37.2], [35.6, 36], [25.8, 32.5], [58.8, 25.5], [67.8, 21.8], [60.1, 18.1], [49.8, 15.6],
];
export const PART_SIZE = JOURNEY_PATH.length;
const CHEST_EVERY = 5;

/** أبعد هذه المحطّة صندوق؟ بعد كلّ خمس محطّات، وعند الأخيرة. */
export const hasChest = (index: number, total: number): boolean => (index + 1) % CHEST_EVERY === 0 || index === total - 1;

/** الجزء الذي فيه المحطّة الحاليّة. ومن أتمّ الكلّ فالأخير. */
export function partOf(current: number, total: number): number {
  const at = current < 0 ? total - 1 : current;
  return Math.max(0, Math.floor(at / PART_SIZE));
}
