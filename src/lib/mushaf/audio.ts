import { SURAH_AYAH_COUNTS } from "@/server/quran-ordinal";
import { PAGE_COUNT, pageStart, type AyahRef } from "./pages";
import type { AyahRange } from "./marks";

// الاستماع في المصحف: الصوت آيةً آية من everyayah.com، يُبثّ منه ولا يُحفظ عندنا. دوالّ نقيّة يستعملها المشغّل.

const SOURCE = "https://everyayah.com/data";

export interface Reciter { id: string; dir: string; ar: string; en: string; ru: string }
/** قرّاء رواية حفص. الأوّلان في كلّ قارئٍ للتعليم ثمّ المرتّل. */
export const RECITERS: readonly Reciter[] = [
  { id: "minshawi-teacher", dir: "Minshawy_Teacher_128kbps", ar: "المنشاوي — المصحف المعلم مع ترديد الأطفال", en: "Al-Minshawi — teaching, with children repeating", ru: "Аль-Миншави — учебное, с повторением детей" },
  { id: "minshawi", dir: "Minshawy_Murattal_128kbps", ar: "المنشاوي — المرتل", en: "Al-Minshawi — murattal", ru: "Аль-Миншави — мураттал" },
  { id: "husary-teacher", dir: "Husary_Muallim_128kbps", ar: "الحصري — المصحف المعلم", en: "Al-Husary — teaching", ru: "Аль-Хусари — учебное" },
  { id: "husary", dir: "Husary_128kbps", ar: "الحصري — المرتل", en: "Al-Husary — murattal", ru: "Аль-Хусари — мураттал" },
  { id: "abdulbasit", dir: "Abdul_Basit_Murattal_192kbps", ar: "عبد الباسط عبد الصمد — المرتل", en: "Abdul Basit — murattal", ru: "Абдуль-Басит — мураттал" },
  { id: "hudhaify", dir: "Hudhaify_128kbps", ar: "علي الحذيفي", en: "Ali Al-Hudhaify", ru: "Али аль-Хузайфи" },
  { id: "ayyoub", dir: "Muhammad_Ayyoub_128kbps", ar: "محمد أيوب", en: "Muhammad Ayyub", ru: "Мухаммад Айюб" },
  { id: "sudais", dir: "Abdurrahmaan_As-Sudais_192kbps", ar: "عبد الرحمن السديس", en: "Abdurrahman As-Sudais", ru: "Абдуррахман ас-Судайс" },
  { id: "shuraym", dir: "Saood_ash-Shuraym_128kbps", ar: "سعود الشريم", en: "Saud Ash-Shuraim", ru: "Сауд аш-Шурейм" },
  { id: "muaiqly", dir: "MaherAlMuaiqly128kbps", ar: "ماهر المعيقلي", en: "Maher Al-Muaiqly", ru: "Махер аль-Муайкли" },
  { id: "alafasy", dir: "Alafasy_128kbps", ar: "مشاري العفاسي", en: "Mishary Alafasy", ru: "Мишари аль-Афаси" },
];

const three = (n: number) => String(n).padStart(3, "0");
export const audioUrl = (reciter: string, a: AyahRef): string =>
  `${SOURCE}/${(RECITERS.find((r) => r.id === reciter) ?? RECITERS[0]!).dir}/${three(a.surah)}${three(a.ayah)}.mp3`;

/** 0 = مستمرّ. */
export const REPEATS = [1, 3, 5, 10, 0] as const;
/** مهلة الترديد بالثواني، أو «same»: بقدر الآية. */
export const GAPS = [0, "same", 3, 5, 10] as const;
export type Gap = (typeof GAPS)[number];
export interface ListenOptions { reciter: string; ayahRepeat: number; rangeRepeat: number; gap: Gap }
export const DEFAULT_OPTIONS: ListenOptions = { reciter: RECITERS[0]!.id, ayahRepeat: 1, rangeRepeat: 1, gap: 0 };

/** ما حُفظ على الجهاز، ويُهمل ما لم يعد صالحاً منه. */
export function readOptions(raw: string | null): ListenOptions {
  let o: Partial<ListenOptions> = {};
  try { o = (JSON.parse(raw ?? "{}") as Partial<ListenOptions> | null) ?? {}; } catch { /* تالف */ }
  const pick = <T,>(value: unknown, of: readonly T[], or: T): T => (of.includes(value as T) ? (value as T) : or);
  return {
    reciter: pick(o.reciter, RECITERS.map((r) => r.id), DEFAULT_OPTIONS.reciter),
    ayahRepeat: pick<number>(o.ayahRepeat, REPEATS, 1),
    rangeRepeat: pick<number>(o.rangeRepeat, REPEATS, 1),
    gap: pick<Gap>(o.gap, GAPS, 0),
  };
}

export function ayahAfter({ surah, ayah }: AyahRef): AyahRef | null {
  if (ayah < SURAH_AYAH_COUNTS[surah]!) return { surah, ayah: ayah + 1 };
  return surah < 114 ? { surah: surah + 1, ayah: 1 } : null;
}
export function ayahBefore({ surah, ayah }: AyahRef): AyahRef | null {
  if (ayah > 1) return { surah, ayah: ayah - 1 };
  return surah > 1 ? { surah: surah - 1, ayah: SURAH_AYAH_COUNTS[surah - 1]! } : null;
}

/** موضع التشغيل: الآية، وكم مرّةً قُرئت، وكم مرّةً تمّ المقطع. */
export interface PlayPoint { at: AyahRef; said: number; rounds: number }

/** ما يلي انتهاء قراءة الآية: تكرارها، ثمّ التي بعدها، ثمّ المقطع من أوّله. null: انتهى. */
export function following(p: PlayPoint, range: AyahRange, o: Pick<ListenOptions, "ayahRepeat" | "rangeRepeat">): PlayPoint | null {
  const said = p.said + 1;
  if (o.ayahRepeat === 0 || said < o.ayahRepeat) return { ...p, said };
  const last = p.at.surah === range.toSurah && p.at.ayah === range.toAyah;
  const next = last ? null : ayahAfter(p.at);
  if (next) return { at: next, said: 0, rounds: p.rounds };
  const rounds = p.rounds + 1;
  return o.rangeRepeat === 0 || rounds < o.rangeRepeat ? { at: { surah: range.fromSurah, ayah: range.fromAyah }, said: 0, rounds } : null;
}

/** من أوّل آيةٍ في الصفحة إلى آخرها. */
export const pageRange = (page: number): AyahRange => {
  const from = pageStart(page), to = page < PAGE_COUNT ? ayahBefore(pageStart(page + 1))! : { surah: 114, ayah: 6 };
  return { fromSurah: from.surah, fromAyah: from.ayah, toSurah: to.surah, toAyah: to.ayah };
};
