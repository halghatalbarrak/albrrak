// توحيد صيغة الجوال السعوديّ — دالّةٌ نقيّة (تصلح للعميل والخادم، بلا تبعيّات).
// تُوحَّد الصيغ المختلفة لنفس الرقم (05XXXXXXXX · +9665XXXXXXXX · 009665… · 5XXXXXXXX) فلا
// يتكرّر الحساب خفيةً. المرجع: علّة إنشاء المستخدم (05… مقابل +9665…).

import { toLatinDigits } from "./digits";

/** أرقام E.164 بلا «+» (9665XXXXXXXX) للسعوديّ؛ وغير المعروف يُترك أرقاماً كما هو. */
export function normalizeSaudiPhone(phone: string): string {
  let d = toLatinDigits(phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2); // بادئة دوليّة 00
  if (d.startsWith("966")) return d; // دوليّ أصلاً
  if (d.startsWith("0") && d.length === 10 && d[1] === "5") return "966" + d.slice(1); // محليّ 05XXXXXXXX
  if (d.startsWith("5") && d.length === 9) return "966" + d; // بلا صفرٍ ولا مفتاح
  return d; // غير معروف الصيغة — يُترك كما هو
}

/** البريد الاصطناعيّ من الصيغة الموحّدة (الهويّة المعتمدة للحسابات الجديدة). */
export const canonicalEmail = (phone: string): string => `u${normalizeSaudiPhone(phone)}@albrrak.app`;

/** البريد الاصطناعيّ من الأرقام الخام (صيغة الحسابات القديمة قبل التوحيد). */
export const legacyEmail = (phone: string): string => `u${toLatinDigits(phone ?? "").replace(/\D/g, "")}@albrrak.app`;

/** صيغ البريد (الموحّد والخام والمحليّ 05…) — تقبل القديم والجديد بلا تغيير المخزَّن، بأيّ صيغةٍ كُتب الرقم. */
export const emailVariants = (phone: string): string[] =>
  [...new Set([canonicalEmail(phone), legacyEmail(phone), ...phoneVariants(phone).slice(2).map(legacyEmail)])];

/** صيغ الرقم الواحد كما قد يكون مخزَّناً: ‎+966… و966… و05… وما كُتب. */
export function phoneVariants(phone: string): string[] {
  const canon = normalizeSaudiPhone(phone);
  const local = /^9665\d{8}$/.test(canon) ? [`0${canon.slice(3)}`] : [];
  return [...new Set([`+${canon}`, canon, ...local, toLatinDigits(phone).trim()])];
}

/** ‎05X XXX XXXX للسعوديّ، وغيره بمفتاحه. */
export function localPhone(phone: string): string {
  const canon = normalizeSaudiPhone(phone), m = /^966(5\d)(\d{3})(\d{4})$/.exec(canon);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : /^0/.test(canon) ? canon : `+${canon}`;
}

/**
 * صيغة العرض الموحّدة للواجهة — تُظهر السعوديّ بـ+9665XXXXXXXX مهما كانت صيغة تخزينه
 * (05… · 9665… بلا + · 009665… · 5…)، بلا تغيير المخزَّن. غير المعروف يُعرض كما هو.
 * دالّةٌ واحدةٌ يمرّ بها كلّ عرض جوالٍ في الواجهة.
 */
export function formatPhoneForDisplay(phone: string | null | undefined): string {
  if (!phone) return "";
  const canon = normalizeSaudiPhone(phone); // 9665XXXXXXXX للسعوديّ
  return canon.startsWith("966") ? `+${canon}` : phone;
}
