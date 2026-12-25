// دوالّ عرض التلفاز النقيّة (ش٤) — قابلةٌ للاختبار بمعزلٍ عن DOM.

const HOME_BG = "/brand/display-home-bg.webp";
/** شاشة المسجد: الصفحة الأولى (المنصّة وصفوف 4–10)، ثمّ البقيّة صفحاتٍ من عمودين. */
const FIRST_PAGE = 10, NEXT_PAGE = 14;

/** صفحات الترتيب كلّه، فلا يسقط طالب. */
export function rankingPages<T>(ranking: readonly T[]): T[][] {
  const pages = [ranking.slice(0, FIRST_PAGE)];
  for (let i = FIRST_PAGE; i < ranking.length; i += NEXT_PAGE) pages.push(ranking.slice(i, i + NEXT_PAGE));
  return pages;
}

/** تقسيم الترتيب إلى منصّة تتويجٍ (الثلاثة الأوائل بترتيب العرض ٢·١·٣) ثمّ صفوف من بعدهم. */
export function partitionRanking<T>(ranking: readonly T[]): { podium: T[]; rows: T[] } {
  const top3 = ranking.slice(0, 3);
  const podium = [top3[1], top3[0], top3[2]].filter((x): x is T => x !== undefined); // ٢ ١ ٣
  return { podium, rows: ranking.slice(3) };
}

/** خلفيّة شاشة البيت: المرفوعة من الإدارة إن وُجدت، وإلّا الافتراضيّة. والفيديو يُعرض عنصرَ <video>. */
export function pickBackground(background: { url: string; type: "IMAGE" | "VIDEO" } | null): { image: string | null; video: string | null } {
  if (background?.type === "VIDEO") return { image: null, video: background.url };
  return { image: background?.url ?? HOME_BG, video: null };
}
