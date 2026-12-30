import { normalizeSaudiPhone } from "./phone";

export interface GuardianToCall { name: string; relation?: string | null; phone: string | null }

/** رقمٌ يصلح للدخول وللواتساب وللاتّصال: جوالٌ سعوديّ، أو دوليّ برمز بلده. دوليٌّ بلا «+». */
export function phoneForWhatsapp(phone: string): string | null {
  const canon = normalizeSaudiPhone(phone);
  if (canon.startsWith("966")) return /^9665\d{8}$/.test(canon) ? canon : null;
  return /^\s*(\+|00)/.test(phone) && /^[1-9]\d{9,14}$/.test(canon) ? canon : null;
}

/** يفتح تطبيق الهاتف على الرقم، أو null إن لم يصلح. */
export function telLink(phone: string | null | undefined): string | null {
  const canon = phone ? phoneForWhatsapp(phone) : null;
  return canon && `tel:+${canon}`;
}
