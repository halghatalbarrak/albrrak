// العرض: أرقامٌ إنجليزيّة (0-9) بكلّ اللغات، وتقويمٌ هجريّ للعربيّة.

import { toLatinDigits } from "./digits";
import { surahNameIn } from "./surah-names-i18n";
import { type Locale } from "./locale";

/** العدد نصّاً للعرض بالأرقام الإنجليزيّة، ولو كان مخزّناً بغيرها. */
export const arNum = (n: number | string): string => toLatinDigits(String(n));

// ─────────── التوطين (PR-1): عرضٌ حسب اللغة بلا تغيير سلوك العربية ───────────

/** العدد للعرض. الأرقام واحدةٌ في كلّ اللغات (انظر `num` للفواصل). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- اللغة تبقى في التوقيع لمن يمرّرها.
export const fmtNum = (n: number | string, _locale?: Locale): string => arNum(n);

/**
 * تاريخ ISO حسب اللغة: العربية بالتقويم الهجريّ (أمّ القرى، كما هو)، والإنجليزية/الروسية
 * بالتقويم الميلاديّ بلغتهما. الاتّساق مع hijri القائم محفوظٌ للعربية (نفس المخرجات).
 */
export function fmtDate(iso: string, locale: Locale): string {
  if (locale === "ar") return hijri(iso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(locale === "ru" ? "ru" : "en-GB", { day: "numeric", month: "long", year: "numeric" })
      .format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return iso;
  }
}

/**
 * عددٌ ومعدودٌ عربيّان صحيحان بأرقامٍ إنجليزيّة: واحدٌ (مفرد)، اثنان (مثنّى)،
 * ٣–١٠ (جمع)، ≥١١ (تمييزٌ مفردٌ منصوب). مثال: count(5,"سطر","سطران","أسطر","سطرًا") → «٥ أسطر».
 */
export function count(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${arNum(n)} ${few}`;
  return `${arNum(n)} ${many}`;
}

/** «س/يوم» بعددٍ ومعدودٍ صحيحين للأسطر: «سطر/يوم»، «٣ أسطر/يوم»، «١٥ سطرًا/يوم». */
export const linesPerDay = (n: number): string => `${count(n, "سطر", "سطران", "أسطر", "سطرًا")}/يوم`;

const NDASH = "–"; // شرطةٌ متوسّطة للمدى، محاطةٌ بمسافتين

/**
 * يعرض موضع آيةٍ أو مدًى باسم السورة وأرقامٍ إنجليزيّة، من مصدر الأسماء الثابت:
 *   • آيةٌ واحدة:        formatAyah(1, 1)          → «الفاتحة ١»
 *   • مدًى في سورة:      formatAyah(1, 1, 1, 6)    → «الفاتحة ١ – ٦»
 *   • مدًى عابرٌ للسور:   formatAyah(112, 1, 114, 6) → «الإخلاص ١ – الناس ٦»
 * يُمرَّر (toSurah, toAyah) للمدى؛ وإن ساويا البداية أو غابا فآيةٌ واحدة.
 */
export function formatAyah(fromSurah: number, fromAyah: number, toSurah?: number, toAyah?: number, locale: Locale = "ar"): string {
  const surahName = (n: number) => surahNameIn(n, locale);
  const start = `${surahName(fromSurah)} ${arNum(fromAyah)}`;
  if (toSurah == null || toAyah == null) return start;
  if (toSurah === fromSurah && toAyah === fromAyah) return start;
  if (toSurah === fromSurah) return `${start} ${NDASH} ${arNum(toAyah)}`;
  return `${start} ${NDASH} ${surahName(toSurah)} ${arNum(toAyah)}`;
}

/** يعرض تاريخ ISO (YYYY-MM-DD) بالتقويم الهجريّ (أمّ القرى) بأرقامٍ إنجليزيّة. */
export function hijri(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", year: "numeric" })
      .format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return arNum(iso);
  }
}
