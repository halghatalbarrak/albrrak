import { apiFetch } from "@/lib/api-fetch";

// تحميل صفحات المصحف: تخطيط الصفحة من الموقع، وخطّ المجمع لها من مكان ملفّات المصحف. لا يُحمَّل إلّا ما طُلب.

/** [سورة، آية، كلمة، رسمها]. الكلمة 0 = علامة نهاية الآية، -1 = ربع الحزب، -2 = السجدة. */
export type Word = [surah: number, ayah: number, word: number, glyph: string];
export type Line = { s: number } | { b: number } | { x: number; w: Word[] };
export interface MushafPageData { p: number; w: number; l: Line[] }

const FONTS = `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/storage/v1/object/public/mushaf/v4`;
const name = (page: number) => `p${String(page).padStart(3, "0")}`;

export const fontOf = (page: number): string => `mushaf-${name(page)}`;

const pages = new Map<number, Promise<MushafPageData>>();
const fonts = new Map<number, Promise<void>>();

const once = <T,>(store: Map<number, Promise<T>>, page: number, load: () => Promise<T>): Promise<T> => {
  const had = store.get(page);
  if (had) return had;
  const run = load();
  store.set(page, run);
  run.catch(() => store.delete(page)); // ما فشل يُعاد طلبه، ولا يبقى الفشل محفوظاً
  return run;
};

export const loadFont = (page: number): Promise<void> => once(fonts, page, async () => {
  const url = `${FONTS}/${name(page)}.woff2`;
  let res = await fetch(url);
  if (!res.ok) { // لم يُنسخ إلى التخزين بعد: يجهّزه الخادم مرّةً واحدة
    await apiFetch("/api/mushaf/fonts", { method: "POST", body: { page } });
    res = await fetch(`${url}?new`);
  }
  if (!res.ok) throw new Error(`mushaf-font-${res.status}`);
  // بالبايتات لا بالرابط: سياسة الأمان تحصر مصادر الخطوط في الموقع.
  const face = new FontFace(fontOf(page), await res.arrayBuffer());
  await face.load();
  document.fonts.add(face);
});

/** تخطيط الصفحة بعد أن يحضر خطّها، فلا تُعرض رموزٌ بغير خطّها. */
export const loadPage = (page: number): Promise<MushafPageData> => once(pages, page, async () => {
  const [res] = await Promise.all([fetch(`/mushaf/v4/${name(page)}.json`), loadFont(page)]);
  if (!res.ok) throw new Error(`mushaf-${res.status}`);
  const data = (await res.json()) as MushafPageData;
  if (data.l.some((l) => "b" in l)) await loadFont(1); // البسملة من صفحة الفاتحة
  return data;
});
