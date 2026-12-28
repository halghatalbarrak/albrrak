// القيم المبذورة في القاعدة (مراحل، دروس، مسارات، أوسمة، جنسيات، إجازات…) محفوظةٌ بالعربية.
// تُعرض بلغة القارئ من قاموس «data»، وما أدخله الناس (أسماء وحلقات وبنود) يبقى كما أُدخل.
import { toLatinDigits } from "@/lib/digits";
import type { Locale } from "@/lib/locale";
import { surahName } from "@/lib/surah-names";
import { surahNameIn } from "@/lib/surah-names-i18n";

const plain = (s: string): string => toLatinDigits(s).normalize("NFC").replace(/[\u064B-\u0652]/g, "").trim();

const SURAH_NO = new Map(Array.from({ length: 114 }, (_, i) => [plain(surahName(i + 1)), i + 1]));
/** «البقرة 1 - البقرة 74»: اسم مرحلةٍ فرعيّة. */
const SPAN = /^(.+?) (\d+) [-–] (.+?) (\d+)$/;

/** نصوصٌ يسبقها ثابتٌ ثمّ اسمٌ كما أُدخل. */
const PREFIX: Record<string, Record<Exclude<Locale, "ar">, string>> = {
  "جني: ": { en: "Picked: ", ru: "Сбор: " },
  "حجز: ": { en: "Held: ", ru: "Удержано: " },
  "إعادة حجز (رفض): ": { en: "Returned (declined): ", ru: "Возврат (отказ): " },
  "إعادة حجز (إلغاء): ": { en: "Returned (cancelled): ", ru: "Возврат (отмена): " },
  "عكس تلقائي لتغيير حالة اليوم": { en: "Reversed automatically: the day’s status changed", ru: "Снято автоматически: изменилось состояние дня" },
  "عكس تأكيد أسبوع مدكر": { en: "Muddakir week confirmation undone", ru: "Подтверждение недели Муддакир отменено" },
};

/** اسم البرنامج محفوظٌ في القاعدة بـ«ال»، ويُعرض بلا «ال». */
const PROGRAM_NAME = /(?<![\u0621-\u064A])((?:[وفبك]\p{M}*){0,2})(ا\p{M}*ل|ل\p{M}*ل)\p{M}*م\p{M}*د\p{M}*ك\p{M}*ر\p{M}*(?![\u0621-\u064A])/gu;

/** «اليوم القرآنيّ» اسمٌ قديمٌ محفوظٌ في القاعدة: يُعرض «برنامج الحصاد»، وبند «الحصاد» يُعرض «اختبارات الحصاد». */
const QURAN_DAY = /ال\p{M}*ي\p{M}*و\p{M}*م\p{M}*\s+ال\p{M}*ق\p{M}*ر\p{M}*(?:آ|ا\u0653)\p{M}*ن\p{M}*ي\p{M}*/gu;
const renamed = (s: string): string => (plain(s) === "الحصاد" ? "اختبارات الحصاد" : s.replace(QURAN_DAY, "برنامج الحصاد"));

export function dataText(stored: string, locale: Locale, dict: (key: string) => string): string {
  const value = stored && renamed(stored).replace(PROGRAM_NAME, (_, before: string, al: string) => `${before}${al.startsWith("ل") ? "ل" : ""}مُدَّكِر`);
  if (locale === "ar" || !value) return value;
  const key = plain(value);
  const hit = dict(key);
  if (hit !== key) return hit;

  const span = SPAN.exec(key);
  const from = span && SURAH_NO.get(span[1]!), to = span && SURAH_NO.get(span[3]!);
  if (span && from && to) return `${surahNameIn(from, locale)} ${span[2]} – ${surahNameIn(to, locale)} ${span[4]}`;
  const surah = SURAH_NO.get(key);
  if (surah) return surahNameIn(surah, locale);

  const prefix = Object.keys(PREFIX).find((p) => key.startsWith(p));
  if (prefix) return PREFIX[prefix]![locale] + toLatinDigits(value).slice(rawLength(value, prefix.length));
  return value;
}

/** طول البادئة في النصّ الأصليّ بتشكيله. */
function rawLength(value: string, letters: number): number {
  let i = 0;
  for (let seen = 0; i < value.length && seen < letters; i++) if (!/[\u064B-\u0652]/.test(value[i]!)) seen++;
  while (/[\u064B-\u0652]/.test(value[i] ?? "")) i++;
  return i;
}
