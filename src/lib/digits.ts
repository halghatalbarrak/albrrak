// أرقام الموقع إنجليزيّة (0123456789) بكلّ اللغات. هنا التحويل الوحيد: للعرض وللإدخال.

// بلا lookbehind: لا تعرفه متصفّحات الآيفون الأقدم.
const FOREIGN = /[٠-٩۰-۹٪]|\d[٫٬]\d/;
const DIGIT = /[٠-٩۰-۹]/g;

export const hasForeignDigits = (s: string): boolean => FOREIGN.test(s);

/** «٥» و«۵» ⟵ «5»، و«٪» ⟵ «%»، والفاصلتان بين الأرقام ⟵ «.» و«,». وما عداها كما هو. */
export function toLatinDigits(s: string): string {
  if (!FOREIGN.test(s)) return s;
  return s
    .replace(DIGIT, (d) => String(d.charCodeAt(0) & 0xf))
    .replace(/٪/g, "%")
    .replace(/(\d)٫(?=\d)/g, "$1.")
    .replace(/(\d)٬(?=\d)/g, "$1,");
}

/** صيغتا النصّ للبحث في محفوظٍ قد يكون بالأرقام العربيّة: «حلقة 3» و«حلقة ٣». */
export function digitVariants(s: string): string[] {
  const latin = toLatinDigits(s);
  return [...new Set([latin, latin.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)))])];
}
